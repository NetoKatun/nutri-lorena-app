const token = process.env.MP_ACCESS_TOKEN
const publicUrl = process.env.PUBLIC_URL

if (!token) {
  console.error('Defina MP_ACCESS_TOKEN antes do teste.')
  process.exit(2)
}
if (!publicUrl?.startsWith('https://')) {
  console.error('PUBLIC_URL precisa ser https para cadastrar o webhook.')
  process.exit(2)
}

const orderId = `smoke-${Date.now()}`
const response = await fetch('https://api.mercadopago.com/checkout/preferences', {
  method: 'POST',
  headers: {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
    'X-Idempotency-Key': orderId,
  },
  body: JSON.stringify({
    items: [{ id: 'smoke', title: 'Teste de integração', quantity: 1, unit_price: 0.01, currency_id: 'BRL' }],
    external_reference: orderId,
    notification_url: `${publicUrl.replace(/\/+$/, '')}/webhooks/mercadopago`,
  }),
  signal: AbortSignal.timeout(10_000),
})

if (!response.ok) {
  console.error(`Falha no Mercado Pago: HTTP ${response.status}`)
  process.exit(1)
}

const preference = await response.json()
console.log(JSON.stringify({ id: preference.id, preferenceUrl: preference.init_point ?? preference.sandbox_init_point }))
