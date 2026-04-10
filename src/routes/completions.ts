import { Router } from 'express'
import type { ChatCompletionRequest, ResolvedAuth, ChatMessage, Session } from '../types'
import { BotpressService } from '../services/botpress'
import { buildBotpressPayload } from '../translators/request'
import {
  buildCompletionResponse,
  buildStreamChunkRole,
  buildStreamChunkContent,
  buildStreamChunkDone,
  buildStreamChunkToolCallDone,
  buildStreamChunkToolCalls,
  buildToolCallResponse,
  formatSSEChunk,
  formatSSEDone,
  generateCompletionId,
  parseToolCalls,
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
    if (!msg || typeof msg.role !== 'string') {
      return { valid: false, error: `messages[${i}] must have 'role' (string)`, param: 'messages' }
    }
    if (!['system', 'user', 'assistant', 'tool'].includes(msg.role)) {
      return { valid: false, error: `messages[${i}].role must be 'system', 'user', 'assistant', or 'tool'`, param: 'messages' }
    }

    if (msg.role === 'tool') {
      if (typeof msg.content !== 'string' || typeof msg.tool_call_id !== 'string') {
        return {
          valid: false,
          error: `messages[${i}] with role 'tool' must have 'content' (string) and 'tool_call_id' (string)`,
          param: 'messages',
        }
      }
      continue
    }

    if (msg.role === 'assistant') {
      const hasStringContent = typeof msg.content === 'string'
      const hasToolCalls = Array.isArray(msg.tool_calls)

      if (!hasStringContent && !(msg.content === null && hasToolCalls)) {
        return {
          valid: false,
          error: `messages[${i}] with role 'assistant' must have 'content' (string) or null with 'tool_calls' (array)`,
          param: 'messages',
        }
      }
      continue
    }

    if (typeof msg.content !== 'string') {
      return {
        valid: false,
        error: `messages[${i}] with role '${msg.role}' must have 'content' (string)`,
        param: 'messages',
      }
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
      tools: Array.isArray(b.tools) ? (b.tools as ChatCompletionRequest['tools']) : undefined,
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
      userText = buildBotpressPayload(body.messages, body.tools)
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
      await handleStreamingRequest(res, botpressService, session, auth, userText, body.model, (body.tools?.length ?? 0) > 0)
    } else {
      await handleNonStreamingRequest(res, botpressService, session, auth, userText, body.model, body.tools)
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
  model: string,
  tools?: ChatCompletionRequest['tools']
): Promise<void> {
  try {
    const botResponse = await botpressService.sendAndWaitForResponse(session, userText, auth.webhookId)
    const parsed = tools?.length ? parseToolCalls(botResponse) : null
    if (parsed) {
      res.json(buildToolCallResponse(parsed.toolCalls, model, userText))
      return
    }

    res.json(buildCompletionResponse(botResponse, model, userText))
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
  model: string,
  hasTools: boolean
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

   const bufferedChunks: string[] = []

  try {
    await botpressService.sendAndStreamResponse(
      session,
      userText,
      auth.webhookId,
      (chunkText: string) => {
        if (closed) return
        if (hasTools) {
          bufferedChunks.push(chunkText)
          return
        }

        res.write(formatSSEChunk(buildStreamChunkContent(completionId, model, created, chunkText)))
      },
      () => {
        if (closed) return
        if (hasTools) {
          const fullResponse = bufferedChunks.join('')
          const parsed = parseToolCalls(fullResponse)

          if (parsed) {
            res.write(formatSSEChunk(buildStreamChunkToolCalls(completionId, model, created, parsed.toolCalls)))
            res.write(formatSSEChunk(buildStreamChunkToolCallDone(completionId, model, created)))
            res.write(formatSSEDone())
            res.end()
            return
          }

          for (const chunkText of bufferedChunks) {
            res.write(formatSSEChunk(buildStreamChunkContent(completionId, model, created, chunkText)))
          }
        }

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
