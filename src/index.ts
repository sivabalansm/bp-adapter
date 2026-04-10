import { loadConfig } from './config'
import { SessionStore } from './session/store'
import { BotpressService } from './services/botpress'
import { createApp } from './app'

const config = loadConfig()
const sessionStore = new SessionStore(config.sessionTtlMs)
const botpressService = new BotpressService(sessionStore)

const app = createApp({ config, sessionStore, botpressService })

const server = app.listen(config.port, () => {
  console.log(`bp-adapter listening on port ${config.port}`)
  console.log(`OpenAI-compatible endpoint: http://localhost:${config.port}/v1/chat/completions`)
  if (config.botpressWebhookId) {
    console.log(`Botpress webhook ID: ${config.botpressWebhookId}`)
  } else {
    console.log('No default webhook ID set - pass via Authorization: Bearer <webhookId>')
  }
})

process.on('SIGTERM', () => {
  sessionStore.destroy()
  server.close()
})

process.on('SIGINT', () => {
  sessionStore.destroy()
  server.close()
})
