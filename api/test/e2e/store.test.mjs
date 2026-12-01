import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { after, before, test } from 'node:test'
import { PDF, PNG, startApi, WEBHOOK_SECRET } from '../helpers.mjs'

let api, admin, hmacSha256
before(async () => {
  api = await startApi()
  ;({ hmacSha256 } = await import('../../dist/common/crypto.js'))
  admin = await api.customer({ role: 'admin' })
})
after(() => api?.stop())

const asAdmin = (method, path, options = {}) => api.call(method, path, { token: admin.token, ...options })
const upload = (buffer, name) => {
  const form = new FormData()
  form.append('file', new Blob([buffer]), name)
  return form
}
const ebookInput = (over = {}) => ({
  slug: `ebook-${randomUUID().slice(0, 8)}`, title: 'Receitas Fit', subtitle: 'Sub', category: 'Receitas', image: 'bowl', price: 49.9,
  oldPrice: 69.9, pages: 80, recipes: 40, badge: null, description: 'Desc', includes: ['A'], forWho: ['B'], ...over,
})
async function newEbook(over) {
  const { body } = await asAdmin('POST', '/admin/ebooks', { body: ebookInput(over) })
  await asAdmin('PUT', `/admin/ebooks/${body.id}/pdf`, { form: upload(PDF, 'a.pdf') })
  return (await asAdmin('PATCH', `/admin/ebooks/${body.id}`, { body: { active: true } })).body
}
const checkout = (user, body) => api.call('POST', '/checkout', { token: user.token, body: { platform: 'app', ...body } })
const library = async (user) => (await api.call('GET', '/me/library', { token: user.token })).body
let nextPayment = 1000
function pay(orderId, over = {}) {
  const payment = { id: nextPayment++, status: 'approved', external_reference: orderId, transaction_amount: 49.9, currency_id: 'BRL', date_created: new Date().toISOString(), ...over }
  api.mp.payments.push(payment)
  return payment
}
const sync = async (orderId) => (await api.call('POST', `/orders/${orderId}/sync`)).body
function webhook(paymentId, { secret = WEBHOOK_SECRET } = {}) {
  const v1 = hmacSha256(secret, `id:${paymentId};request-id:req-1;ts:1700000000;`)
  return api.call('POST', `/webhooks/mercadopago?data.id=${paymentId}&type=payment`, { body: {}, headers: { 'x-signature': `ts=1700000000,v1=${v1}`, 'x-request-id': 'req-1' } })
}
async function buy(user, ebook) {
  const { body } = await checkout(user, { kind: 'ebook', slug: ebook.slug })
  const payment = pay(body.orderId, { transaction_amount: ebook.price })
  assert.equal((await sync(body.orderId)).status, 'approved')
  const item = await api.eventually(async () => (await library(user)).items.find((i) => i.ebook.slug === ebook.slug && i.status === 'sent'))
  return { orderId: body.orderId, payment, item }
}

test('blog: rascunho invisível, publicado visível, formato do app', async () => {
  const input = { slug: 'meu-artigo', title: 'T', excerpt: 'E', category: 'Fitness', image: 'bowl', readMinutes: 4, body: '## Oi' }
  const { body: post, status } = await asAdmin('POST', '/admin/posts', { body: input })
  assert.equal(status, 201)
  assert.equal((await api.call('GET', '/posts/meu-artigo')).status, 404)
  assert.equal((await asAdmin('POST', '/admin/posts', { body: input })).status, 409)
  await asAdmin('PATCH', `/admin/posts/${post.id}`, { body: { published: true } })
  const read = (await api.call('GET', '/posts/meu-artigo')).body
  assert.deepEqual(Object.keys(read), ['id', 'slug', 'title', 'excerpt', 'category', 'image', 'readMinutes', 'publishedAt', 'body'])
  assert.equal((await api.call('GET', '/posts')).body.length, 1)
  assert.equal((await asAdmin('PATCH', `/admin/posts/${post.id}`, { body: { title: null } })).status, 400)
  assert.equal((await asAdmin('DELETE', `/admin/posts/${post.id}`)).status, 204)
  assert.equal((await asAdmin('DELETE', `/admin/posts/${post.id}`)).status, 404)
})

test('e-book só vai à venda com PDF válido; catálogo não expõe o arquivo', async () => {
  const { body: ebook } = await asAdmin('POST', '/admin/ebooks', { body: ebookInput({ slug: 'catalogo' }) })
  assert.equal((await asAdmin('PATCH', `/admin/ebooks/${ebook.id}`, { body: { active: true } })).status, 409)
  assert.equal((await asAdmin('PUT', `/admin/ebooks/${ebook.id}/pdf`, { form: upload(PNG, 'falso.pdf') })).status, 400)
  assert.equal((await asAdmin('PUT', `/admin/ebooks/${ebook.id}/pdf`, { form: upload(PDF, 'a.pdf') })).body.hasPdf, true)
  await asAdmin('PATCH', `/admin/ebooks/${ebook.id}`, { body: { active: true } })
  const found = (await api.call('GET', '/catalog')).body.ebooks.find((e) => e.slug === 'catalogo')
  assert.deepEqual(Object.keys(found), ['id', 'slug', 'title', 'subtitle', 'category', 'image', 'price', 'oldPrice', 'pages', 'recipes', 'badge', 'description', 'includes', 'forWho', 'available'])
  assert.equal(found.available, true)
  assert.equal(found.price, 49.9)
  assert.equal((await api.call('GET', '/catalog')).body.settings.bundleAvailable, false)

  const { pdfPath } = await api.prisma.ebook.findUniqueOrThrow({ where: { id: ebook.id } })
  await asAdmin('PATCH', '/admin/settings', { body: { bundlePrice: 99.9, bundleActive: true } })
  await api.prisma.ebook.update({ where: { id: ebook.id }, data: { pdfPath: null } })
  const unavailable = (await api.call('GET', '/catalog')).body
  assert.equal(unavailable.ebooks.find((e) => e.id === ebook.id).available, false)
  assert.equal(unavailable.settings.bundleAvailable, false)
  assert.equal((await checkout(await api.customer(), { kind: 'bundle' })).status, 409)

  await api.prisma.ebook.update({ where: { id: ebook.id }, data: { pdfPath } })
  assert.equal((await api.call('GET', '/catalog')).body.settings.bundleAvailable, true)
  await asAdmin('PATCH', '/admin/settings', { body: { bundleActive: false } })
  assert.equal((await asAdmin('POST', '/admin/ebooks', { body: ebookInput({ price: -1 }) })).status, 400)
  assert.equal((await asAdmin('DELETE', `/admin/ebooks/${ebook.id}`)).status, 204)
})

test('mídia: imagem real é servida; SVG e path traversal não', async () => {
  const sent = await asAdmin('POST', '/admin/media', { form: upload(PNG, 'x.png') })
  assert.match(sent.body.path, /^media\/[\w-]+\.png$/)
  const got = await api.call('GET', `/${sent.body.path}`)
  assert.equal(got.headers.get('content-type'), 'image/png')
  assert.ok(got.raw.equals(PNG))
  assert.equal((await asAdmin('POST', '/admin/media', { form: upload(Buffer.from('<svg/>'), 'x.png') })).status, 400)
  assert.equal((await api.call('GET', '/media/..%2Fpdf%2Fa.png')).status, 404)
  assert.equal((await api.call('GET', '/media/%2e%2e/%2e%2e/package.json')).status, 404)
})

test('compra completa: checkout → pagamento → e-mail → download → confirmação', async () => {
  const user = await api.customer()
  const ebook = await newEbook()
  const started = await checkout(user, { kind: 'ebook', slug: ebook.slug })
  assert.equal(started.status, 201)
  assert.equal(started.body.url, 'https://mp.test/sandbox')
  const preference = api.mp.preferences.at(-1)
  assert.equal(preference.items[0].unit_price, 49.9, 'preço vem do servidor')
  assert.equal(preference.external_reference, started.body.orderId)

  assert.equal((await sync(started.body.orderId)).status, 'pending')
  const back = await api.call('GET', `/checkout/return?pedido=${started.body.orderId}`)
  assert.equal(back.status, 302)
  assert.equal(back.headers.get('location'), `nutrilorena://checkout/retorno?pedido=${started.body.orderId}`)

  pay(started.body.orderId)
  assert.deepEqual(await sync(started.body.orderId), { status: 'approved', title: 'Receitas Fit', kind: 'ebook' })
  const item = await api.eventually(async () => (await library(user)).items.find((i) => i.status === 'sent'))
  assert.equal(item.resendsLeft, 3)
  assert.deepEqual(Object.keys(item), ['id', 'email', 'status', 'error', 'lastSentAt', 'confirmedAt', 'purchasedAt', 'ebook', 'resendsLeft'])

  const link = new URL(api.mail.outbox.findLast((m) => m.to === user.email).button.url).pathname
  const pdf = await api.call('GET', link)
  assert.equal(pdf.headers.get('content-type'), 'application/pdf')
  assert.ok(pdf.raw.equals(PDF))
  assert.equal((await api.call('GET', '/downloads/inventado')).status, 404)

  const stranger = await api.customer()
  assert.equal((await api.call('POST', `/purchases/${item.id}/confirm`, { token: stranger.token })).status, 404)
  assert.equal((await api.call('POST', `/purchases/${item.id}/resend`, { token: stranger.token })).status, 404)
  assert.deepEqual((await api.call('POST', `/purchases/${item.id}/confirm`, { token: user.token })).body, { ok: true })
  assert.equal((await library(user)).items[0].status, 'confirmed')

  assert.equal((await checkout(user, { kind: 'ebook', slug: ebook.slug })).status, 409, 'já tem o e-book')
  assert.equal((await asAdmin('DELETE', `/admin/ebooks/${ebook.id}`)).status, 409, 'e-book vendido não é excluído')
  assert.equal((await asAdmin('GET', '/admin/orders?status=approved')).body.items[0].customerEmail, user.email)
  assert.ok((await asAdmin('GET', '/admin/purchases')).body.total >= 1)
})

test('limite de 3 reenvios por dia, mesmo com pedidos simultâneos', async () => {
  const user = await api.customer()
  const { item } = await buy(user, await newEbook())
  const results = await Promise.all([1, 2, 3, 4, 5].map(() => api.call('POST', `/purchases/${item.id}/resend`, { token: user.token })))
  assert.equal(results.filter((r) => r.body.sent).length, 3)
  const denied = results.find((r) => !r.body.sent)
  assert.equal(denied.status, 200)
  assert.equal(denied.body.left, 0)
  assert.match(denied.body.error, /amanhã/)
  assert.equal((await library(user)).items[0].resendsLeft, 0)
  assert.equal((await asAdmin('POST', `/admin/purchases/${item.id}/resend`)).body.sent, true, 'administradora não tem limite')
})

test('webhook: só com assinatura válida, idempotente e sem e-mail duplicado', async () => {
  const user = await api.customer()
  const ebook = await newEbook()
  const { body } = await checkout(user, { kind: 'ebook', slug: ebook.slug })
  const payment = pay(body.orderId)
  assert.equal((await webhook(payment.id, { secret: 'errado' })).status, 401)
  assert.equal((await library(user)).items.length, 0)
  const results = await Promise.all([webhook(payment.id), webhook(payment.id), webhook(payment.id), sync(body.orderId)])
  assert.deepEqual(results.slice(0, 3).map((r) => r.status), [200, 200, 200])
  await api.eventually(async () => (await library(user)).items[0]?.status === 'sent')
  await new Promise((r) => setTimeout(r, 200))
  assert.equal(api.mail.outbox.filter((m) => m.to === user.email && /e-book/.test(m.subject)).length, 1)
  assert.equal((await webhook(999999)).status, 200, 'pagamento inexistente é ignorado')
})

test('valor menor que o pedido não libera o produto', async () => {
  const user = await api.customer()
  const ebook = await newEbook()
  const { body } = await checkout(user, { kind: 'ebook', slug: ebook.slug })
  pay(body.orderId, { transaction_amount: 1 })
  assert.equal((await sync(body.orderId)).status, 'pending')
  assert.equal((await library(user)).items.length, 0)
})

test('recusado e depois aprovado no mesmo pedido', async () => {
  const user = await api.customer()
  const ebook = await newEbook()
  const { body } = await checkout(user, { kind: 'ebook', slug: ebook.slug })
  pay(body.orderId, { status: 'rejected', date_created: '2026-01-01T00:00:00Z' })
  assert.equal((await sync(body.orderId)).status, 'rejected')
  pay(body.orderId)
  assert.equal((await sync(body.orderId)).status, 'approved')
})

test('reembolso retira o acesso, derruba o link e permite comprar de novo', async () => {
  const user = await api.customer()
  const ebook = await newEbook()
  const { orderId, payment } = await buy(user, ebook)
  const link = new URL(api.mail.outbox.findLast((m) => m.to === user.email).button.url).pathname
  payment.status = 'refunded'
  await webhook(payment.id)
  assert.equal((await sync(orderId)).status, 'cancelled')
  assert.equal((await library(user)).items.length, 0)
  assert.equal((await api.call('GET', link)).status, 404)
  // Notificação atrasada do mesmo pagamento não devolve o acesso.
  payment.status = 'approved'
  await webhook(payment.id)
  assert.equal((await library(user)).items.length, 0)
  await buy(user, ebook)
})

test('dois pagamentos do mesmo e-book: reembolsar um mantém o acesso', async () => {
  const user = await api.customer()
  const ebook = await newEbook()
  const [a, b] = [(await checkout(user, { kind: 'ebook', slug: ebook.slug })).body, (await checkout(user, { kind: 'ebook', slug: ebook.slug })).body]
  const first = pay(a.orderId)
  pay(b.orderId)
  await sync(a.orderId)
  await sync(b.orderId)
  first.status = 'refunded'
  await webhook(first.id)
  assert.equal((await library(user)).items.length, 1)
})

test('kit: desligado por padrão, cobre todos os e-books à venda', async () => {
  const user = await api.customer()
  assert.equal((await checkout(user, { kind: 'bundle' })).status, 404)
  assert.equal((await asAdmin('PATCH', '/admin/settings', { body: { bundleActive: true } })).status, 400, 'exige preço')
  await asAdmin('PATCH', '/admin/settings', { body: { bundleActive: true, bundlePrice: 99.9, bundleTitle: 'Kit', supportEmail: 'ajuda@teste.com' } })
  const { body } = await checkout(user, { kind: 'bundle' })
  pay(body.orderId, { transaction_amount: 99.9 })
  assert.equal((await sync(body.orderId)).status, 'approved')
  assert.equal((await library(user)).items.length, (await api.call('GET', '/catalog')).body.ebooks.length)
})

test('falha de e-mail: compra fica "failed" e a tarefa automática entrega depois', async () => {
  const { DeliveryService } = await import('../../dist/delivery/delivery.service.js')
  const user = await api.customer()
  const ebook = await newEbook()
  api.mail.fail = true
  const { body } = await checkout(user, { kind: 'ebook', slug: ebook.slug })
  pay(body.orderId)
  await sync(body.orderId)
  const failed = await api.eventually(async () => (await library(user)).items.find((i) => i.status === 'failed'))
  assert.match(failed.error, /Não foi possível/)
  assert.equal((await api.call('POST', `/purchases/${failed.id}/confirm`, { token: user.token })).status, 409)
  api.mail.fail = false
  await new Promise((r) => setTimeout(r, 200))
  await api.prisma.purchase.update({ where: { id: failed.id }, data: { lockedUntil: null } })
  await api.app.get(DeliveryService).retryPending()
  assert.equal((await library(user)).items[0].status, 'sent')
})

test('Mercado Pago fora do ar: checkout 502 e sync devolve o último estado', async () => {
  const user = await api.customer()
  const ebook = await newEbook()
  const { body } = await checkout(user, { kind: 'ebook', slug: ebook.slug })
  api.mp.down = true
  assert.equal((await checkout(user, { kind: 'ebook', slug: ebook.slug })).status, 502)
  assert.equal((await sync(body.orderId)).status, 'pending')
  api.mp.down = false
  assert.equal((await sync(randomUUID())).status, 'not_found')
})

test('tarefa de conferência aprova pedido cujo webhook se perdeu', async () => {
  const { OrdersService } = await import('../../dist/orders/orders.service.js')
  const user = await api.customer()
  const ebook = await newEbook()
  const { body } = await checkout(user, { kind: 'ebook', slug: ebook.slug })
  pay(body.orderId)
  await api.prisma.order.update({ where: { id: body.orderId }, data: { createdAt: new Date(Date.now() - 10 * 60_000) } })
  await api.app.get(OrdersService).reconcilePending()
  assert.equal((await library(user)).items.length, 1)
})
