import { Router } from 'express'
import type { ChatCompletionRequest, ResolvedAuth, ChatMessage, Session } from '../types'
import { BotpressService } from '../services/botpress'
import { extractUserMessage } from '../translators/request'
import {
  buildCompletionResponse,
  buildStreamChunkRole,
  buildStreamChunkContent,
  buildStreamChunkDone,
  formatSSEChunk,
  formatSSEDone,
  generateCompletionId,
} from '../translators/response'
import { createErrorResponse, mapBotpressErrorToStatus } from '../utils/errors'

function validateRequest(body: unknown): { valid: true; data: ChatCompletionRequest } | { valid: false; error: string; param: string | null } {
  if (!body || typeof body !== 'object') {
    return { valid: false, error: 'Request body must be a JSON object', param: null }
  }

  const b = body as Record<string, unknown>

  if (typeof b.model !== 'string' || b.model.length === 0) {
    return { valid: false, error: "'model' is required", param: 'model' }
  }

  if (!Array.isArray(b.messages) || b.messages.length === 0) {
    return { valid: false, error: "'messages' is required and must be a non-empty array", param: 'messages' }
  }

  for (let i = 0; i < b.messages.length; i++) {
    const msg = b.messages[i] as Record<string, unknown>
    if (!msg || typeof msg.role !== 'string' || typeof msg.content !== 'string') {
      return { valid: false, error: `messages[${i}] must have 'role' (string) and 'content' (string)`, param: 'messages' }
    }
    if (!['system', 'user', 'assistant'].includes(msg.role)) {
      return { valid: false, error: `messages[${i}].role must be 'system', 'user', or 'assistant'`, param: 'messages' }
    }
  }

  if (b.n !== undefined && b.n !== null && b.n !== 1) {
    return { valid: false, error: "'n' > 1 is not supported. This adapter returns exactly one completion.", param: 'n' }
  }

  return {
    valid: true,
    data: {
      model: b.model as string,
      messages: b.messages as ChatMessage[],
      stream: b.stream === true,
      user: typeof b.user === 'string' ? b.user : undefined,
    },
  }
}

function resolveAuth(locals: Record<string, unknown>): ResolvedAuth | null {
  const auth = locals.auth
  if (!auth || typeof auth !== 'object') return null
  const a = auth as Record<string, unknown>
  if (typeof a.webhookId !== 'string') return null
  return {
    webhookId: a.webhookId,
    encryptionKey: typeof a.encryptionKey === 'string' ? a.encryptionKey : undefined,
  }
}

export function createCompletionsRouter(botpressService: BotpressService): Router {
  const router = Router()

  router.post('/chat/completions', async (req, res) => {
    const auth = resolveAuth(res.locals as Record<string, unknown>)
    if (!auth) {
      res.status(401).json(createErrorResponse('Authentication failed', 'authentication_error', null, null))
      return
    }

    const sessionKey = typeof req.headers['x-session-id'] === 'string'
      ? req.headers['x-session-id']
      : `default:${auth.webhookId}`
    res.setHeader('x-session-id', sessionKey)

    const validation = validateRequest(req.body)
    if (!validation.valid) {
      res.status(400).json(createErrorResponse(validation.error, 'invalid_request_error', validation.param, null))
      return
    }
    const body = validation.data

    let userText: string
    try {
      userText = extractUserMessage(body.messages)
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'The last message must have role "user"'
      res.status(400).json(createErrorResponse(msg, 'invalid_request_error', 'messages', null))
      return
    }

    let session: Session
    try {
      const result = await botpressService.getOrCreateSession(sessionKey, auth.webhookId, auth.encryptionKey)
      session = result.session
    } catch (err) {
      const { status, body: errorBody } = mapBotpressErrorToStatus(err)
      res.status(status).json(errorBody)
      return
    }

    if (body.stream) {
      await handleStreamingRequest(res, botpressService, session, auth, userText, body.model)
    } else {
      await handleNonStreamingRequest(res, botpressService, session, auth, userText, body.model)
    }
  })

  return router
}

async function handleNonStreamingRequest(
  res: import('express').Response,
  botpressService: BotpressService,
  session: Session,
  auth: ResolvedAuth,
  userText: string,
  model: string
): Promise<void> {
  try {
    const botResponse = await botpressService.sendAndWaitForResponse(session, userText, auth.webhookId)
    const response = buildCompletionResponse(botResponse, model, userText)
    res.json(response)
  } catch (err) {
    const { status, body } = mapBotpressErrorToStatus(err)
    res.status(status).json(body)
  }
}

async function handleStreamingRequest(
  res: import('express').Response,
  botpressService: BotpressService,
  session: Session,
  auth: ResolvedAuth,
  userText: string,
  model: string
): Promise<void> {
  res.setHeader('Content-Type', 'text/event-stream')
  res.setHeader('Cache-Control', 'no-cache')
  res.setHeader('Connection', 'keep-alive')
  res.setHeader('X-Accel-Buffering', 'no')
  res.flushHeaders()

  const completionId = generateCompletionId()
  const created = Math.floor(Date.now() / 1000)
  let closed = false

  res.req.on('close', () => {
    closed = true
  })

  res.write(formatSSEChunk(buildStreamChunkRole(completionId, model, created)))

  try {
    await botpressService.sendAndStreamResponse(
      session,
      userText,
      auth.webhookId,
      (chunkText: string) => {
        if (closed) return
        res.write(formatSSEChunk(buildStreamChunkContent(completionId, model, created, chunkText)))
      },
      () => {
        if (closed) return
        res.write(formatSSEChunk(buildStreamChunkDone(completionId, model, created)))
        res.write(formatSSEDone())
        res.end()
      },
      (err: Error) => {
        if (closed) return
        res.write(`data: ${JSON.stringify({ error: { message: err.message, type: 'server_error' } })}\n\n`)
        res.write(formatSSEDone())
        res.end()
      }
    )
  } catch (err) {
    if (!closed) {
      res.write(`data: ${JSON.stringify({ error: { message: err instanceof Error ? err.message : 'Unknown error', type: 'server_error' } })}\n\n`)
      res.write(formatSSEDone())
      res.end()
    }
  }
}
