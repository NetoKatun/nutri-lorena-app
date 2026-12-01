const url = process.env.PUBLIC_HEALTH_URL
const webhook = process.env.MONITOR_WEBHOOK_URL

if (!url) {
  console.error('Defina PUBLIC_HEALTH_URL')
  process.exit(2)
}

let lastHealthy = true
setInterval(check, 60_000)
await check()

async function check() {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(10_000) })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    lastHealthy = true
  } catch (error) {
    if (lastHealthy) await alert(`API indisponível: ${error instanceof Error ? error.message : String(error)}`)
    lastHealthy = false
  }
}

async function alert(message) {
  console.error(message)
  if (!webhook) return
  await fetch(webhook, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ text: message }),
  }).catch(() => undefined)
}
