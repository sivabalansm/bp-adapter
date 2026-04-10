import type { AppConfig } from './types'

const DEFAULT_PORT = 4000
const DEFAULT_SESSION_TTL_MS = 3_600_000

export function loadConfig(): AppConfig {
  const port = parseInt(process.env.PORT ?? String(DEFAULT_PORT), 10)
  const botpressWebhookId = process.env.BOTPRESS_WEBHOOK_ID ?? ''
  const botpressEncryptionKey = process.env.BOTPRESS_ENCRYPTION_KEY || undefined
  const sessionTtlMs = parseInt(
    process.env.SESSION_TTL_MS ?? String(DEFAULT_SESSION_TTL_MS),
    10
  )

  return {
    port,
    botpressWebhookId,
    botpressEncryptionKey,
    sessionTtlMs,
  }
}
