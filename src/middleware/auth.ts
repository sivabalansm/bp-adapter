import type { Request, Response, NextFunction } from 'express'
import type { AppConfig, ResolvedAuth } from '../types'
import { createErrorResponse } from '../utils/errors'

export function createAuthMiddleware(config: AppConfig) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const resolved = resolveAuth(req, config)

    if (!resolved) {
      const body = createErrorResponse(
        'No Botpress webhook ID provided. Set BOTPRESS_WEBHOOK_ID env var or pass via Authorization header.',
        'authentication_error',
        null,
        'missing_webhook_id'
      )
      res.status(401).json(body)
      return
    }

    res.locals.auth = resolved
    next()
  }
}

function resolveAuth(req: Request, config: AppConfig): ResolvedAuth | null {
  const header = req.headers.authorization
  if (header?.startsWith('Bearer ')) {
    const token = header.slice(7)
    const colonIndex = token.indexOf(':')

    if (colonIndex > 0) {
      return {
        webhookId: token.slice(0, colonIndex),
        encryptionKey: token.slice(colonIndex + 1),
      }
    }

    return { webhookId: token, encryptionKey: config.botpressEncryptionKey }
  }

  if (config.botpressWebhookId) {
    return {
      webhookId: config.botpressWebhookId,
      encryptionKey: config.botpressEncryptionKey,
    }
  }

  return null
}
