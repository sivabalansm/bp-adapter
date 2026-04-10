import express from 'express'
import type { AppConfig } from './types'
import { SessionStore } from './session/store'
import { BotpressService } from './services/botpress'
import { createAuthMiddleware } from './middleware/auth'
import { createModelsRouter } from './routes/models'
import { createCompletionsRouter } from './routes/completions'
import { createErrorResponse } from './utils/errors'

export interface AppDeps {
  config: AppConfig
  sessionStore: SessionStore
  botpressService: BotpressService
}

export function createApp(deps: AppDeps): express.Express {
  const app = express()

  app.use(express.json({ limit: '1mb' }))

  app.use((_req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*')
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, x-session-id')
    res.setHeader('Access-Control-Expose-Headers', 'x-session-id')
    if (_req.method === 'OPTIONS') {
      res.sendStatus(204)
      return
    }
    next()
  })

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok' })
  })

  app.use('/v1', createAuthMiddleware(deps.config))
  app.use('/v1', createModelsRouter())
  app.use('/v1', createCompletionsRouter(deps.botpressService))

  app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    if ('type' in err && (err as Record<string, unknown>).type === 'entity.parse.failed') {
      res.status(400).json(
        createErrorResponse('Invalid JSON in request body', 'invalid_request_error', null, null)
      )
      return
    }
    res.status(500).json(
      createErrorResponse(err.message, 'server_error', null, null)
    )
  })

  return app
}
