import { BadGatewayException, ConflictException, Injectable, Logger, NotFoundException, ServiceUnavailableException } from '@nestjs/common'
import type { AuthUser } from '../auth/decorators.js'
import { skipTake } from '../common/pagination.js'
import { DAY, fromNow, MINUTE } from '../common/time.js'
import { Env } from '../config/env.js'
import { isBundleAvailable, isEbookAvailable } from '../catalog/availability.js'
import { DeliveryService } from '../delivery/delivery.service.js'
import type { Order } from '../generated/prisma/client.js'
import { MercadoPagoService } from '../payments/mercado-pago.service.js'
import { summarizePayments, type Outcome, type Payment } from '../payments/payment-status.js'
import { PrismaService, type Tx } from '../prisma/prisma.module.js'
import { isAnonymizedEmail } from '../auth/privacy.js'
import type { AdminOrdersDto, AdminOrdersQuery, CheckoutInput, CheckoutResultDto, OrderSyncDto } from './orders.dto.js'

/** Aprovado ou reembolsado: consultar o pagamento de novo não muda o que a tela mostra. */
const isSettled = (order: Order) => order.approvedAt !== null

@Injectable()
export class OrdersService {
  private readonly log = new Logger(OrdersService.name)

  constructor(
    private readonly prisma: PrismaService,
    private readonly mercadoPago: MercadoPagoService,
    private readonly delivery: DeliveryService,
    private readonly env: Env,
  ) {}

  /** Cria o pedido com o preço do servidor (nunca do app) e a página de pagamento. */
  async checkout(user: AuthUser, input: CheckoutInput): Promise<CheckoutResultDto> {
    if (!this.mercadoPago.configured) throw new ServiceUnavailableException('O pagamento ainda não está disponível.')
    const product = input.kind === 'ebook' ? await this.ebookProduct(user.id, input.slug!) : await this.bundleProduct(user.id)
    const order = await this.prisma.order.create({
      data: {
        userId: user.id,
        kind: input.kind,
        title: product.title,
        amount: product.amount,
        environment: this.env.MP_ENVIRONMENT,
        platform: input.platform,
        items: { create: product.ebookIds.map((ebookId) => ({ ebookId })) },
      },
    })
    try {
      const preference = await this.mercadoPago.createPreference({ orderId: order.id, title: product.title, amount: product.amount, email: user.email })
      await this.prisma.order.update({ where: { id: order.id }, data: { preferenceId: preference.id } })
      return { url: preference.url, orderId: order.id }
    } catch (error) {
      this.log.error(`Pedido ${order.id}: ${error instanceof Error ? error.message : error}`)
      await this.prisma.order.update({ where: { id: order.id }, data: { status: 'cancelled' } })
      throw new BadGatewayException('Não foi possível iniciar o pagamento. Tente novamente.')
    }
  }

  /** Consulta o pagamento e devolve o estado do pedido. Se o Mercado Pago falhar, vale o último estado salvo. */
  async sync(orderId: string): Promise<OrderSyncDto> {
    const order = await this.prisma.order.findUnique({ where: { id: orderId } })
    if (!order) return { status: 'not_found' }
    const current = isSettled(order) ? order : await this.reconcile(order)
    return { status: current.status, title: current.title, kind: current.kind }
  }

  /** Webhook: o conteúdo da notificação não é confiável, então o pagamento é sempre consultado. */
  async handlePaymentNotification(paymentId: string) {
    const payment = await this.mercadoPago.getPayment(paymentId)
    const order = payment?.external_reference ? await this.findByReference(payment.external_reference) : null
    if (!payment || !order) return
    // A busca pode demorar a indexar: a consulta direta garante o dado mais recente deste pagamento.
    const others = (await this.mercadoPago.findPayments(order.id)).filter((p) => String(p.id) !== String(payment.id))
    await this.apply(order.id, [payment, ...others])
  }

  /** Rede de segurança para webhooks perdidos. */
  async reconcilePending() {
    if (!this.mercadoPago.configured) return
    const orders = await this.prisma.order.findMany({
      where: { approvedAt: null, status: 'pending', preferenceId: { not: null }, createdAt: { gt: fromNow(-4 * DAY), lt: fromNow(-2 * MINUTE) } },
      orderBy: { updatedAt: 'asc' },
      take: 50,
    })
    for (const order of orders) {
      await this.reconcile(order)
      await this.prisma.order.updateMany({ where: { id: order.id, status: 'pending' }, data: { updatedAt: new Date() } })
    }
  }

  /** Endereço do app (ou do site) para onde a cliente volta depois de pagar. */
  async returnUrl(orderId: string) {
    const order = await this.prisma.order.findUnique({ where: { id: orderId } })
    if (!order) throw new NotFoundException('Pedido não encontrado.')
    const path = `checkout/retorno?pedido=${order.id}`
    return order.platform === 'web' && this.env.WEB_URL ? `${this.env.WEB_URL}/${path}` : `${this.env.APP_SCHEME}://${path}`
  }

  async list(query: AdminOrdersQuery): Promise<AdminOrdersDto> {
    const where = query.status ? { status: query.status } : {}
    const [orders, total] = await Promise.all([
      this.prisma.order.findMany({ where, ...skipTake(query), orderBy: { createdAt: 'desc' }, include: { user: true } }),
      this.prisma.order.count({ where }),
    ])
    return {
      total,
      items: orders.map((o) => ({
        id: o.id,
        title: o.title,
        kind: o.kind,
        amount: Number(o.amount),
        status: o.status,
        environment: o.environment,
        customerName: o.user.fullName,
        customerEmail: o.user.email,
        paymentId: o.paymentId,
        approvedAt: o.approvedAt,
        createdAt: o.createdAt,
      })),
    }
  }

  private async reconcile(order: Order): Promise<Order> {
    if (!order.preferenceId || !this.mercadoPago.configured) return order
    try {
      return await this.apply(order.id, await this.mercadoPago.findPayments(order.id))
    } catch (error) {
      this.log.warn(`Pedido ${order.id}: ${error instanceof Error ? error.message : error}`)
      return order
    }
  }

  /** Aplica o resultado dos pagamentos. Pode rodar várias vezes e em paralelo: o pedido fica travado. */
  private async apply(orderId: string, payments: Payment[]): Promise<Order> {
    const result = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM orders WHERE id = ${orderId}::uuid FOR UPDATE`
      const order = await tx.order.findUniqueOrThrow({ where: { id: orderId } })
      const own = payments.filter((p) => p.external_reference === orderId)
      const outcome = summarizePayments(own, Number(order.amount))
      const released = outcome ? await this.transition(tx, order, outcome) : []
      return { order: await tx.order.findUniqueOrThrow({ where: { id: orderId } }), released, underpaid: !outcome && own.some((p) => p.status === 'approved') }
    })
    if (result.underpaid) this.log.error(`Pedido ${orderId}: pagamento aprovado com valor ou moeda diferente do pedido.`)
    // O e-mail sai depois do commit. Se falhar, a tarefa automática tenta de novo.
    for (const purchaseId of result.released) void this.delivery.deliverAutomatically(purchaseId)
    return result.order
  }

  private async transition(tx: Tx, order: Order, { status, payment }: Outcome): Promise<string[]> {
    const paymentId = String(payment.id)
    if (status === 'refunded') {
      // Reembolso só desfaz uma aprovação do mesmo pagamento; depois disso o pedido é definitivo.
      if (order.status === 'cancelled' || (order.approvedAt && order.paymentId !== paymentId)) return []
      await tx.order.update({ where: { id: order.id }, data: { status: 'cancelled', paymentId, approvedAt: order.approvedAt ?? new Date() } })
      await this.revokePurchases(tx, order.id)
      return []
    }
    if (isSettled(order)) return []
    if (status !== 'approved') {
      await tx.order.update({ where: { id: order.id }, data: { status, paymentId } })
      return []
    }
    await tx.order.update({ where: { id: order.id }, data: { status, paymentId, approvedAt: new Date() } })
    return this.grantPurchases(tx, order)
  }

  /** Libera os e-books do pedido. Devolve as compras que precisam de envio. */
  private async grantPurchases(tx: Tx, order: Order) {
    const { email } = await tx.user.findUniqueOrThrow({ where: { id: order.userId } })
    if (isAnonymizedEmail(email)) return []
    const items = await tx.orderItem.findMany({ where: { orderId: order.id }, orderBy: { ebookId: 'asc' } })
    const released: string[] = []
    for (const { ebookId } of items) {
      const key = { userId: order.userId, ebookId }
      const created = await tx.purchase.createManyAndReturn({ data: [{ ...key, orderId: order.id, email }], skipDuplicates: true })
      if (created.length) {
        released.push(created[0].id)
        continue
      }
      // Já teve este e-book: só reativa se a compra anterior foi reembolsada.
      const restored = await tx.purchase.updateManyAndReturn({
        where: { ...key, revokedAt: { not: null } },
        data: { orderId: order.id, email, revokedAt: null, deliveryStatus: 'pending', deliveryError: null, lastSentAt: null, confirmedAt: null, lockedUntil: null, autoAttempts: 0 },
      })
      released.push(...restored.map((p) => p.id))
    }
    return released
  }

  /** Reembolso: retira o acesso, a menos que outro pedido pago da mesma cliente cubra o e-book. */
  private async revokePurchases(tx: Tx, orderId: string) {
    for (const purchase of await tx.purchase.findMany({ where: { orderId, revokedAt: null } })) {
      const other = await tx.order.findFirst({
        where: { userId: purchase.userId, status: 'approved', id: { not: orderId }, items: { some: { ebookId: purchase.ebookId } } },
      })
      await tx.purchase.update({ where: { id: purchase.id }, data: other ? { orderId: other.id } : { revokedAt: new Date() } })
    }
  }

  private async ebookProduct(userId: string, slug: string) {
    const ebook = await this.prisma.ebook.findFirst({ where: { slug, active: true } })
    if (!ebook) throw new NotFoundException('E-book não encontrado.')
    if (!isEbookAvailable(ebook)) throw new ConflictException('Este e-book ainda não está disponível para compra.')
    if ((await this.ownedIds(userId)).has(ebook.id)) throw new ConflictException('Você já tem este e-book. Ele está em Minhas compras.')
    return { title: ebook.title, amount: Number(ebook.price), ebookIds: [ebook.id] }
  }

  private async bundleProduct(userId: string) {
    const settings = await this.prisma.storeSettings.findUniqueOrThrow({ where: { id: 1 } })
    const ebooks = await this.prisma.ebook.findMany({ where: { active: true } })
    if (!settings.bundleActive || Number(settings.bundlePrice) <= 0 || ebooks.length === 0) {
      throw new NotFoundException('O kit não está disponível no momento.')
    }
    if (!isBundleAvailable(settings, ebooks)) throw new ConflictException('O kit ainda não está disponível para compra.')
    const owned = await this.ownedIds(userId)
    if (ebooks.every((e) => owned.has(e.id))) throw new ConflictException('Você já tem todos os e-books do kit.')
    return { title: settings.bundleTitle, amount: Number(settings.bundlePrice), ebookIds: ebooks.map((e) => e.id) }
  }

  private async ownedIds(userId: string) {
    const purchases = await this.prisma.purchase.findMany({ where: { userId, revokedAt: null }, select: { ebookId: true } })
    return new Set(purchases.map((p) => p.ebookId))
  }

  private findByReference(reference: string) {
    return /^[0-9a-f-]{36}$/i.test(reference) ? this.prisma.order.findUnique({ where: { id: reference } }) : null
  }
}
