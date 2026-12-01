import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, UnauthorizedException } from '@nestjs/common'
import { randomToken, sha256 } from '../common/crypto.js'
import { DAY, fromNow, MINUTE } from '../common/time.js'
import { Env } from '../config/env.js'
import { Prisma, type User, type UserTokenType } from '../generated/prisma/client.js'
import { MailService } from '../mail/mail.service.js'
import { PrismaService, type Tx } from '../prisma/prisma.module.js'
import type { AuthUser } from './decorators.js'
import type { ChangePasswordInput, LoginInput, RegisterInput, ResetPasswordInput } from './dto.js'
import { anonymizedEmailFor } from './privacy.js'
import { hashPassword, verifyPassword } from './passwords.js'
import { SessionService, type ClientInfo } from './session.service.js'

const TOKEN_TTL: Record<UserTokenType, number> = { verify_email: 2 * DAY, reset_password: 60 * MINUTE }

/** Intervalo mínimo entre dois e-mails do mesmo tipo para a mesma conta. */
const TOKEN_COOLDOWN = MINUTE

@Injectable()
export class AuthService {
  private readonly log = new Logger(AuthService.name)

  constructor(
    private readonly prisma: PrismaService,
    private readonly sessions: SessionService,
    private readonly mail: MailService,
    private readonly env: Env,
  ) {}

  /** Cria a conta. O login só é liberado depois de confirmar o e-mail. */
  async register(input: RegisterInput) {
    const passwordHash = await hashPassword(input.password)
    let user: User
    try {
      user = await this.prisma.user.create({ data: { email: input.email, fullName: input.fullName, passwordHash } })
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('Este e-mail já tem conta. Entre com ele.')
      }
      throw error
    }
    await this.sendVerification(user)
    return { message: 'Conta criada! Confira seu e-mail para confirmar o cadastro.' }
  }

  async login(input: LoginInput, client: ClientInfo) {
    const user = await this.prisma.user.findUnique({ where: { email: input.email } })
    if (!(await verifyPassword(user?.passwordHash, input.password)) || !user) {
      throw new UnauthorizedException('E-mail ou senha incorretos.')
    }
    // Só depois de conferir a senha, para não revelar contas a terceiros.
    if (!user.emailVerifiedAt) throw new ForbiddenException('Confirme seu e-mail pelo link que enviamos antes de entrar.')
    const tokens = await this.sessions.open(user.id, client)
    return { ...tokens, user: { id: user.id, email: user.email, fullName: user.fullName, role: user.role } }
  }

  /** Resposta idêntica exista ou não a conta; o envio acontece fora da requisição. */
  resendVerification(email: string) {
    this.inBackground(async () => {
      const user = await this.prisma.user.findUnique({ where: { email } })
      if (user && !user.emailVerifiedAt) await this.sendVerification(user)
    })
    return { message: 'Se houver uma conta pendente com este e-mail, enviamos um novo link de confirmação.' }
  }

  async verifyEmail(rawToken: string) {
    await this.prisma.$transaction(async (tx) => {
      const userId = await this.consumeToken(tx, 'verify_email', rawToken)
      await tx.user.updateMany({ where: { id: userId, emailVerifiedAt: null }, data: { emailVerifiedAt: new Date() } })
    })
    return { message: 'E-mail confirmado! Você já pode entrar.' }
  }

  forgotPassword(email: string) {
    this.inBackground(async () => {
      const user = await this.prisma.user.findUnique({ where: { email } })
      if (user) await this.sendReset(user)
    })
    return { message: 'Se houver uma conta com este e-mail, enviamos um link para criar uma nova senha.' }
  }

  /** Redefine a senha e encerra todas as sessões. Também confirma o e-mail (a pessoa provou ter acesso a ele). */
  async resetPassword(input: ResetPasswordInput) {
    const passwordHash = await hashPassword(input.password)
    await this.prisma.$transaction(async (tx) => {
      const userId = await this.consumeToken(tx, 'reset_password', input.token)
      const user = await tx.user.findUniqueOrThrow({ where: { id: userId } })
      await tx.user.update({ where: { id: userId }, data: { passwordHash, emailVerifiedAt: user.emailVerifiedAt ?? new Date() } })
      await this.sessions.revokeAll(userId, { tx })
    })
    return { message: 'Senha alterada. Entre com a nova senha.' }
  }

  /** Troca a senha mantendo só a sessão atual. */
  async changePassword(current: AuthUser, input: ChangePasswordInput) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: current.id } })
    if (!(await verifyPassword(user.passwordHash, input.currentPassword))) throw new BadRequestException('A senha atual está incorreta.')
    const passwordHash = await hashPassword(input.newPassword)
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: user.id }, data: { passwordHash } })
      await tx.userToken.deleteMany({ where: { userId: user.id, type: 'reset_password' } })
      await this.sessions.revokeAll(user.id, { except: current.sessionId, tx })
    })
    return { message: 'Senha alterada.' }
  }

  async exportPersonalData(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        fullName: true,
        role: true,
        emailVerifiedAt: true,
        createdAt: true,
        updatedAt: true,
        sessions: {
          select: { id: true, userAgent: true, ip: true, createdAt: true, lastUsedAt: true, expiresAt: true, revokedAt: true },
          orderBy: { createdAt: 'asc' },
        },
        tokens: {
          select: { type: true, createdAt: true, expiresAt: true, usedAt: true },
          orderBy: { createdAt: 'asc' },
        },
        orders: {
          select: {
            id: true,
            kind: true,
            title: true,
            amount: true,
            status: true,
            environment: true,
            platform: true,
            preferenceId: true,
            paymentId: true,
            approvedAt: true,
            createdAt: true,
            updatedAt: true,
            items: { select: { ebook: { select: { slug: true, title: true } } } },
          },
          orderBy: { createdAt: 'asc' },
        },
        purchases: {
          select: {
            id: true,
            email: true,
            deliveryStatus: true,
            deliveryError: true,
            lastSentAt: true,
            confirmedAt: true,
            revokedAt: true,
            autoAttempts: true,
            createdAt: true,
            updatedAt: true,
            ebook: { select: { slug: true, title: true } },
            attempts: {
              select: { kind: true, success: true, error: true, createdAt: true },
              orderBy: { createdAt: 'asc' },
            },
            links: {
              select: { createdAt: true, expiresAt: true, downloads: true },
              orderBy: { createdAt: 'asc' },
            },
          },
          orderBy: { createdAt: 'asc' },
        },
      },
    })
    if (!user) throw new NotFoundException('Conta não encontrada.')

    return {
      formatVersion: 1,
      exportedAt: new Date().toISOString(),
      account: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        role: user.role,
        emailVerifiedAt: user.emailVerifiedAt,
        createdAt: user.createdAt,
        updatedAt: user.updatedAt,
      },
      sessions: user.sessions,
      accountTokens: user.tokens,
      orders: user.orders.map(({ amount, items, ...order }) => ({
        ...order,
        amount: Number(amount),
        items: items.map(({ ebook }) => ebook),
      })),
      purchases: user.purchases.map(({ ebook, ...purchase }) => ({
        ...purchase,
        ebook,
        links: purchase.links,
        attempts: purchase.attempts,
      })),
    }
  }

  async deleteAccount(userId: string, currentPassword: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM users WHERE role = 'admin' ORDER BY id FOR UPDATE`
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId}::uuid FOR UPDATE`
      const user = await tx.user.findUnique({ where: { id: userId } })
      if (!user) throw new NotFoundException('Conta não encontrada.')
      if (!(await verifyPassword(user.passwordHash, currentPassword))) throw new BadRequestException('A senha atual está incorreta.')

      if (user.role === 'admin' && (await tx.user.count({ where: { role: 'admin' } })) <= 1) {
        throw new ConflictException('A última administradora não pode excluir a própria conta.')
      }

      const orderCount = await tx.order.count({ where: { userId } })
      await tx.userToken.deleteMany({ where: { userId } })
      await tx.session.deleteMany({ where: { userId } })

      if (orderCount === 0) {
        await tx.user.delete({ where: { id: userId } })
        return
      }

      const purchases = await tx.purchase.findMany({ where: { userId }, select: { id: true } })
      const purchaseIds = purchases.map(({ id }) => id)
      if (purchaseIds.length > 0) {
        await tx.downloadLink.deleteMany({ where: { purchaseId: { in: purchaseIds } } })
        await tx.deliveryAttempt.updateMany({ where: { purchaseId: { in: purchaseIds } }, data: { error: null } })
        await tx.purchase.updateMany({
          where: { userId, revokedAt: null },
          data: { revokedAt: new Date(), lockedUntil: null },
        })
        await tx.purchase.updateMany({ where: { userId }, data: { email: anonymizedEmailFor(userId), deliveryError: null } })
      }

      await tx.user.update({
        where: { id: userId },
        data: {
          email: anonymizedEmailFor(userId),
          fullName: 'Conta anonimizada',
          passwordHash: await hashPassword(randomToken()),
          role: 'customer',
          emailVerifiedAt: null,
        },
      })
    })
  }

  private async sendVerification(user: User) {
    const token = await this.createToken(user.id, 'verify_email')
    if (!token) return
    await this.trySend(user.email, 'Confirme seu e-mail', [`Olá, ${user.fullName}!`, 'Confirme seu e-mail para ativar sua conta. O link vale por 48 horas.', 'Se você não criou esta conta, ignore esta mensagem.'], {
      label: 'Confirmar e-mail',
      url: `${this.env.PUBLIC_URL}/conta/confirmar?token=${token}`,
    })
  }

  private async sendReset(user: User) {
    const token = await this.createToken(user.id, 'reset_password')
    if (!token) return
    await this.trySend(user.email, 'Crie uma nova senha', [`Olá, ${user.fullName}!`, 'Use o botão abaixo para criar uma nova senha. O link vale por 1 hora.', 'Se não foi você que pediu, ignore esta mensagem: sua senha continua a mesma.'], {
      label: 'Criar nova senha',
      url: `${this.env.PUBLIC_URL}/conta/redefinir-senha?token=${token}`,
    })
  }

  /** Falha de e-mail não derruba o cadastro: a pessoa pode pedir o link de novo. */
  private async trySend(to: string, subject: string, paragraphs: string[], button: { label: string; url: string }) {
    try {
      await this.mail.send({ to, subject, paragraphs, button })
    } catch (error) {
      this.log.error(`Falha ao enviar "${subject}": ${error instanceof Error ? error.message : error}`)
    }
  }

  /** Gera um token novo e invalida os anteriores do mesmo tipo. `null` = pedido rápido demais. */
  private async createToken(userId: string, type: UserTokenType) {
    const recent = await this.prisma.userToken.findFirst({ where: { userId, type, usedAt: null, createdAt: { gt: fromNow(-TOKEN_COOLDOWN) } } })
    if (recent) return null
    const token = randomToken()
    await this.prisma.$transaction([
      this.prisma.userToken.deleteMany({ where: { userId, type } }),
      this.prisma.userToken.create({ data: { userId, type, tokenHash: sha256(token), expiresAt: fromNow(TOKEN_TTL[type]) } }),
    ])
    return token
  }

  private async consumeToken(tx: Tx, type: UserTokenType, rawToken: string) {
    const now = new Date()
    const tokenHash = sha256(rawToken)
    const used = await tx.userToken.updateMany({ where: { tokenHash, type, usedAt: null, expiresAt: { gt: now } }, data: { usedAt: now } })
    if (used.count === 0) throw new BadRequestException('Este link é inválido ou já expirou. Peça um novo.')
    return (await tx.userToken.findUniqueOrThrow({ where: { tokenHash } })).userId
  }

  private inBackground(task: () => Promise<void>) {
    task().catch((error) => this.log.error(error instanceof Error ? error.stack : String(error)))
  }
}
