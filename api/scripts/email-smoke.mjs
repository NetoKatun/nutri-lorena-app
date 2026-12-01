import nodemailer from 'nodemailer'

const to = process.env.SMOKE_EMAIL_TO
if (!to) {
  console.error('Defina SMOKE_EMAIL_TO com Gmail e Outlook separados em execuções diferentes.')
  process.exit(2)
}
if (!process.env.SMTP_HOST) {
  console.error('Defina as variáveis SMTP_* antes do teste.')
  process.exit(2)
}

const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST,
  port: Number(process.env.SMTP_PORT ?? 587),
  secure: process.env.SMTP_SECURE === 'true',
  auth: process.env.SMTP_USER
    ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD }
    : undefined,
})

await transporter.sendMail({
  from: process.env.MAIL_FROM,
  to,
  subject: 'Nutri Lorena - teste de entrega',
  text: 'Teste de confirmação de conta e entrega de e-mail.',
})
console.log(`E-mail enviado para ${to}`)
