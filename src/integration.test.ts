import request from 'supertest'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp } from './app'
import { SessionStore } from './session/store'
import { BotpressService } from './services/botpress'

type ListenerEvent = 'message_created' | 'error'
type ListenerHandler = (payload: { isBot: boolean; userId: string; payload: { type: string; text: string } }) => void

let botResponseTexts = ['Hello from bot']

const {
  connectMock,
  createConversationMock,
  createMessageMock,
  listenConversationMock,
  listenerOnMock,
  listenerOffMock,
  listenerDisconnectMock,
  isApiErrorMock,
} = vi.hoisted(() => ({
  connectMock: vi.fn(),
  createConversationMock: vi.fn(),
  createMessageMock: vi.fn(),
  listenConversationMock: vi.fn(),
  listenerOnMock: vi.fn(),
  listenerOffMock: vi.fn(),
  listenerDisconnectMock: vi.fn(),
  isApiErrorMock: vi.fn<(value: unknown) => boolean>(),
}))

vi.mock('@botpress/chat', () => {
  class ChatHTTPError extends Error {
    status: number

    constructor(status: number, message: string) {
      super(message)
      this.status = status
    }
  }

  return {
    Client: {
      connect: connectMock,
    },
    ChatHTTPError,
    isApiError: isApiErrorMock,
  }
})

function setupBotpressMocks(): void {
  botResponseTexts = ['Hello from bot']
  createConversationMock.mockResolvedValue({ conversation: { id: 'conv-1' } })
  createMessageMock.mockResolvedValue({})
  listenerDisconnectMock.mockResolvedValue(undefined)
  listenerOffMock.mockReturnValue(undefined)
  listenConversationMock.mockImplementation(async () => ({
    on: listenerOnMock.mockImplementation((event: ListenerEvent, handler: ListenerHandler) => {
      if (event === 'message_created') {
        botResponseTexts.forEach((text, index) => {
          setTimeout(() => {
            handler({
              isBot: true,
              userId: 'bot',
              payload: { type: 'text', text },
            })
          }, 50 + index)
        })
      }
    }),
    off: listenerOffMock,
    disconnect: listenerDisconnectMock,
  }))

  connectMock.mockImplementation(async () => ({
    user: { id: 'user-1', key: 'key-1' },
    createConversation: createConversationMock,
    createMessage: createMessageMock,
    listenConversation: listenConversationMock,
  }))

  isApiErrorMock.mockReset()
  isApiErrorMock.mockReturnValue(false)
}

function createTestContext(options?: { webhookId?: string }) {
  const config = {
    port: 0,
    botpressWebhookId: options?.webhookId ?? '',
    botpressEncryptionKey: undefined,
    sessionTtlMs: 3_600_000,
  }
  const sessionStore = new SessionStore(config.sessionTtlMs)
  const botpressService = new BotpressService(sessionStore)
  const app = createApp({ config, sessionStore, botpressService })

  return { app, sessionStore }
}

async function collectStreamingResponse(app: ReturnType<typeof createApp>, body: Record<string, unknown>) {
  return request(app)
    .post('/v1/chat/completions')
    .set('Authorization', 'Bearer test-webhook')
    .buffer(true)
    .parse((res, callback) => {
      let data = ''
      res.setEncoding('utf8')
      res.on('data', (chunk) => {
        data += chunk
      })
      res.on('end', () => callback(null, data))
    })
    .send(body)
}

function parseSSEPayloads(raw: string): Array<Record<string, unknown> | '[DONE]'> {
  return raw
    .split('\n')
    .filter((line) => line.startsWith('data: '))
    .map((line) => line.slice(6))
    .map((payload) => (payload === '[DONE]' ? '[DONE]' : JSON.parse(payload) as Record<string, unknown>))
}

describe('app integration', () => {
  afterEach(() => {
    vi.clearAllMocks()
  })

  beforeEach(() => {
    setupBotpressMocks()
  })

  it('GET /health returns 200 with ok status', async () => {
    const { app, sessionStore } = createTestContext()

    try {
      const response = await request(app).get('/health')

      expect(response.status).toBe(200)
      expect(response.body).toEqual({ status: 'ok' })
    } finally {
      sessionStore.destroy()
    }
  })

  it('GET /v1/models with auth returns 200 with models list', async () => {
    const { app, sessionStore } = createTestContext()

    try {
      const response = await request(app)
        .get('/v1/models')
        .set('Authorization', 'Bearer test-webhook')

      expect(response.status).toBe(200)
      expect(response.body).toEqual({
        object: 'list',
        data: [
          {
            id: 'botpress',
            object: 'model',
            created: 1700000000,
            owned_by: 'botpress',
          },
        ],
      })
    } finally {
      sessionStore.destroy()
    }
  })

  it('GET /v1/models without auth returns 401', async () => {
    const { app, sessionStore } = createTestContext()

    try {
      const response = await request(app).get('/v1/models')

      expect(response.status).toBe(401)
      expect(response.body.error.type).toBe('authentication_error')
    } finally {
      sessionStore.destroy()
    }
  })

  it('POST /v1/chat/completions with valid request returns OpenAI response shape', async () => {
    const { app, sessionStore } = createTestContext()

    try {
      const response = await request(app)
        .post('/v1/chat/completions')
        .set('Authorization', 'Bearer test-webhook')
        .send({
          model: 'botpress',
          messages: [{ role: 'user', content: 'Hello' }],
        })

      expect(response.status).toBe(200)
      expect(response.body.id).toMatch(/^chatcmpl-[a-f0-9]{24}$/)
      expect(response.body.object).toBe('chat.completion')
      expect(response.body.model).toBe('botpress')
      expect(response.body.choices).toEqual([
        {
          index: 0,
          message: { role: 'assistant', content: 'Hello from bot' },
          finish_reason: 'stop',
        },
      ])
      expect(response.body.usage).toEqual({
        prompt_tokens: 2,
        completion_tokens: 4,
        total_tokens: 6,
      })
    } finally {
      sessionStore.destroy()
    }
  })

  it('stream: true without tools returns SSE text chunks and done marker', async () => {
    const { app, sessionStore } = createTestContext()

    try {
      const response = await collectStreamingResponse(app, {
        model: 'botpress',
        stream: true,
        messages: [{ role: 'user', content: 'Hello' }],
      })

      expect(response.status).toBe(200)
      expect(response.headers['content-type']).toContain('text/event-stream')
      expect(response.body).toContain('data: {')
      expect(response.body).toContain('data: [DONE]')

      const events = parseSSEPayloads(response.body as string)
      const chunks = events.filter((event): event is Record<string, unknown> => event !== '[DONE]')
      const doneEvent = events[events.length - 1]

      expect(chunks.some((event) => {
        const choices = event.choices as Array<{ delta?: { content?: string } }> | undefined
        return choices?.[0]?.delta?.content === 'Hello from bot'
      })).toBe(true)
      expect(chunks.some((event) => {
        const choices = event.choices as Array<{ finish_reason?: string | null }> | undefined
        return choices?.[0]?.finish_reason === 'stop'
      })).toBe(true)
      expect(doneEvent).toBe('[DONE]')
    } finally {
      sessionStore.destroy()
    }
  })

  it('POST /v1/chat/completions with empty messages returns 400', async () => {
    const { app, sessionStore } = createTestContext()

    try {
      const response = await request(app)
        .post('/v1/chat/completions')
        .set('Authorization', 'Bearer test-webhook')
        .send({ model: 'botpress', messages: [] })

      expect(response.status).toBe(400)
      expect(response.body.error.message).toBe("'messages' is required and must be a non-empty array")
    } finally {
      sessionStore.destroy()
    }
  })

  it('missing model returns 400', async () => {
    const { app, sessionStore } = createTestContext()

    try {
      const response = await request(app)
        .post('/v1/chat/completions')
        .set('Authorization', 'Bearer test-webhook')
        .send({ messages: [{ role: 'user', content: 'Hello' }] })

      expect(response.status).toBe(400)
      expect(response.body.error.message).toBe("'model' is required")
    } finally {
      sessionStore.destroy()
    }
  })

  it('last message not user returns 400 with specific error', async () => {
    const { app, sessionStore } = createTestContext()

    try {
      const response = await request(app)
        .post('/v1/chat/completions')
        .set('Authorization', 'Bearer test-webhook')
        .send({
          model: 'botpress',
          messages: [
            { role: 'user', content: 'Hello' },
            { role: 'assistant', content: 'Hi' },
          ],
        })

      expect(response.status).toBe(400)
      expect(response.body.error.message).toBe('The last message must have role "user"')
      expect(response.body.error.param).toBe('messages')
    } finally {
      sessionStore.destroy()
    }
  })

  it('n: 2 returns 400', async () => {
    const { app, sessionStore } = createTestContext()

    try {
      const response = await request(app)
        .post('/v1/chat/completions')
        .set('Authorization', 'Bearer test-webhook')
        .send({
          model: 'botpress',
          n: 2,
          messages: [{ role: 'user', content: 'Hello' }],
        })

      expect(response.status).toBe(400)
      expect(response.body.error.param).toBe('n')
    } finally {
      sessionStore.destroy()
    }
  })

  it('tools are accepted and included in prompt formatting', async () => {
    const { app, sessionStore } = createTestContext()

    try {
      const response = await request(app)
        .post('/v1/chat/completions')
        .set('Authorization', 'Bearer test-webhook')
        .send({
          model: 'botpress',
          tools: [{ type: 'function' }],
          messages: [{ role: 'user', content: 'Hello' }],
        })

      expect(response.status).toBe(200)
      expect(response.body.object).toBe('chat.completion')
      expect(createMessageMock).toHaveBeenCalledWith({
        conversationId: 'conv-1',
        payload: {
          type: 'text',
          text: `[AVAILABLE_TOOLS]
${JSON.stringify([{ type: 'function' }])}
[/AVAILABLE_TOOLS]

When you need to call tools, respond ONLY with one or more tool_call blocks in this exact format, and no other text:
<tool_call>{"name":"tool_name","arguments":{"key":"value"}}</tool_call>
You may output multiple tool_call blocks.
If you don't need to call a tool, respond normally with text.

Hello`,
        },
      })
    } finally {
      sessionStore.destroy()
    }
  })

  it('stream: true with tools emits tool_calls delta and tool_calls finish reason', async () => {
    const { app, sessionStore } = createTestContext()
    botResponseTexts = ['<tool_call>{"name":"bash","arguments":{"cmd":"ls"}}</tool_call>']

    try {
      const response = await collectStreamingResponse(app, {
        model: 'botpress',
        stream: true,
        tools: [{ type: 'function', function: { name: 'bash' } }],
        messages: [{ role: 'user', content: 'List files' }],
      })

      expect(response.status).toBe(200)
      expect(response.headers['content-type']).toContain('text/event-stream')
      expect(response.body).toContain('data: {')
      expect(response.body).toContain('data: [DONE]')

      const events = parseSSEPayloads(response.body as string)
      const chunks = events.filter((event): event is Record<string, unknown> => event !== '[DONE]')

      expect(chunks.some((event) => {
        const choices = event.choices as Array<{ delta?: { tool_calls?: Array<{ function?: { name?: string; arguments?: string } }> } }> | undefined
        return choices?.[0]?.delta?.tool_calls?.[0]?.function?.name === 'bash'
          && choices?.[0]?.delta?.tool_calls?.[0]?.function?.arguments === '{"cmd":"ls"}'
      })).toBe(true)
      expect(chunks.some((event) => {
        const choices = event.choices as Array<{ finish_reason?: string | null }> | undefined
        return choices?.[0]?.finish_reason === 'tool_calls'
      })).toBe(true)
      expect(events[events.length - 1]).toBe('[DONE]')
    } finally {
      sessionStore.destroy()
    }
  })

  it('stream: true with tools and plain text emits content chunks and stop finish reason', async () => {
    const { app, sessionStore } = createTestContext()

    try {
      const response = await collectStreamingResponse(app, {
        model: 'botpress',
        stream: true,
        tools: [{ type: 'function', function: { name: 'bash' } }],
        messages: [{ role: 'user', content: 'Hello' }],
      })

      expect(response.status).toBe(200)
      expect(response.headers['content-type']).toContain('text/event-stream')
      expect(response.body).toContain('data: {')
      expect(response.body).toContain('data: [DONE]')

      const events = parseSSEPayloads(response.body as string)
      const chunks = events.filter((event): event is Record<string, unknown> => event !== '[DONE]')

      expect(chunks.some((event) => {
        const choices = event.choices as Array<{ delta?: { content?: string; tool_calls?: unknown[] } }> | undefined
        return choices?.[0]?.delta?.content === 'Hello from bot' && !choices?.[0]?.delta?.tool_calls
      })).toBe(true)
      expect(chunks.some((event) => {
        const choices = event.choices as Array<{ finish_reason?: string | null }> | undefined
        return choices?.[0]?.finish_reason === 'stop'
      })).toBe(true)
      expect(events[events.length - 1]).toBe('[DONE]')
    } finally {
      sessionStore.destroy()
    }
  })

  it('stop array is silently ignored and returns 200', async () => {
    const { app, sessionStore } = createTestContext()

    try {
      const response = await request(app)
        .post('/v1/chat/completions')
        .set('Authorization', 'Bearer test-webhook')
        .send({
          model: 'botpress',
          stop: ['x'],
          messages: [{ role: 'user', content: 'Hello' }],
        })

      expect(response.status).toBe(200)
      expect(response.body.object).toBe('chat.completion')
    } finally {
      sessionStore.destroy()
    }
  })

  it('max_tokens is silently ignored and returns 200', async () => {
    const { app, sessionStore } = createTestContext()

    try {
      const response = await request(app)
        .post('/v1/chat/completions')
        .set('Authorization', 'Bearer test-webhook')
        .send({
          model: 'botpress',
          max_tokens: 100,
          messages: [{ role: 'user', content: 'Hello' }],
        })

      expect(response.status).toBe(200)
      expect(response.body.object).toBe('chat.completion')
    } finally {
      sessionStore.destroy()
    }
  })

  it('temperature is silently ignored and returns 200', async () => {
    const { app, sessionStore } = createTestContext()

    try {
      const response = await request(app)
        .post('/v1/chat/completions')
        .set('Authorization', 'Bearer test-webhook')
        .send({
          model: 'botpress',
          temperature: 0.7,
          messages: [{ role: 'user', content: 'Hello' }],
        })

      expect(response.status).toBe(200)
      expect(response.body.object).toBe('chat.completion')
    } finally {
      sessionStore.destroy()
    }
  })

  it('top_p is silently ignored and returns 200', async () => {
    const { app, sessionStore } = createTestContext()

    try {
      const response = await request(app)
        .post('/v1/chat/completions')
        .set('Authorization', 'Bearer test-webhook')
        .send({
          model: 'botpress',
          top_p: 0.9,
          messages: [{ role: 'user', content: 'Hello' }],
        })

      expect(response.status).toBe(200)
      expect(response.body.object).toBe('chat.completion')
    } finally {
      sessionStore.destroy()
    }
  })

  it('stream as string is treated as non-streaming and returns 200', async () => {
    const { app, sessionStore } = createTestContext()

    try {
      const response = await request(app)
        .post('/v1/chat/completions')
        .set('Authorization', 'Bearer test-webhook')
        .send({
          model: 'botpress',
          stream: 'true',
          messages: [{ role: 'user', content: 'Hello' }],
        })

      expect(response.status).toBe(200)
      expect(response.body.object).toBe('chat.completion')
    } finally {
      sessionStore.destroy()
    }
  })

  it('response_format empty object is silently ignored and returns 200', async () => {
    const { app, sessionStore } = createTestContext()

    try {
      const response = await request(app)
        .post('/v1/chat/completions')
        .set('Authorization', 'Bearer test-webhook')
        .send({
          model: 'botpress',
          response_format: {},
          messages: [{ role: 'user', content: 'Hello' }],
        })

      expect(response.status).toBe(200)
      expect(response.body.object).toBe('chat.completion')
    } finally {
      sessionStore.destroy()
    }
  })

  it('response_format string is silently ignored and returns 200', async () => {
    const { app, sessionStore } = createTestContext()

    try {
      const response = await request(app)
        .post('/v1/chat/completions')
        .set('Authorization', 'Bearer test-webhook')
        .send({
          model: 'botpress',
          response_format: 'json',
          messages: [{ role: 'user', content: 'Hello' }],
        })

      expect(response.status).toBe(200)
      expect(response.body.object).toBe('chat.completion')
    } finally {
      sessionStore.destroy()
    }
  })

  it('response_format json_object is silently ignored and returns 200', async () => {
    const { app, sessionStore } = createTestContext()

    try {
      const response = await request(app)
        .post('/v1/chat/completions')
        .set('Authorization', 'Bearer test-webhook')
        .send({
          model: 'botpress',
          response_format: { type: 'json_object' },
          messages: [{ role: 'user', content: 'Hello' }],
        })

      expect(response.status).toBe(200)
      expect(response.body.object).toBe('chat.completion')
    } finally {
      sessionStore.destroy()
    }
  })

  it('tool message without tool_call_id returns 400', async () => {
    const { app, sessionStore } = createTestContext()

    try {
      const response = await request(app)
        .post('/v1/chat/completions')
        .set('Authorization', 'Bearer test-webhook')
        .send({
          model: 'botpress',
          messages: [{ role: 'tool', content: 'Hello' }],
        })

      expect(response.status).toBe(400)
      expect(response.body.error.message).toBe("messages[0] with role 'tool' must have 'content' (string) and 'tool_call_id' (string)")
    } finally {
      sessionStore.destroy()
    }
  })

  it('tool result messages are accepted and formatted for Botpress', async () => {
    const { app, sessionStore } = createTestContext()

    try {
      const response = await request(app)
        .post('/v1/chat/completions')
        .set('Authorization', 'Bearer test-webhook')
        .send({
          model: 'botpress',
          messages: [
            { role: 'user', content: 'List files' },
            {
              role: 'assistant',
              content: null,
              tool_calls: [
                {
                  id: 'call_1',
                  type: 'function',
                  function: { name: 'bash', arguments: '{"cmd":"ls"}' },
                },
              ],
            },
            { role: 'tool', content: 'file1', tool_call_id: 'call_1' },
          ],
        })

      expect(response.status).toBe(200)
      expect(createMessageMock).toHaveBeenCalledWith({
        conversationId: 'conv-1',
        payload: {
          type: 'text',
          text: `[TOOL_RESULT id="call_1" name="bash"]
file1
[/TOOL_RESULT]`,
        },
      })
    } finally {
      sessionStore.destroy()
    }
  })

  it('response with tool_call blocks returns proper tool_calls', async () => {
    const { app, sessionStore } = createTestContext()
    botResponseTexts = ['<tool_call>{"name":"bash","arguments":{"cmd":"ls"}}</tool_call>']

    try {
      const response = await request(app)
        .post('/v1/chat/completions')
        .set('Authorization', 'Bearer test-webhook')
        .send({
          model: 'botpress',
          tools: [{ type: 'function', function: { name: 'bash' } }],
          messages: [{ role: 'user', content: 'List files' }],
        })

      expect(response.status).toBe(200)
      expect(response.body.choices).toHaveLength(1)
      expect(response.body.choices[0].message).toEqual({
        role: 'assistant',
        content: null,
        tool_calls: [
          {
            id: expect.stringMatching(/^call_/),
            type: 'function',
            function: { name: 'bash', arguments: '{"cmd":"ls"}' },
          },
        ],
      })
      expect(response.body.choices[0].finish_reason).toBe('tool_calls')
    } finally {
      sessionStore.destroy()
    }
  })

  it('response without tool_call blocks returns normal text even with tools in request', async () => {
    const { app, sessionStore } = createTestContext()

    try {
      const response = await request(app)
        .post('/v1/chat/completions')
        .set('Authorization', 'Bearer test-webhook')
        .send({
          model: 'botpress',
          tools: [{ type: 'function', function: { name: 'bash' } }],
          messages: [{ role: 'user', content: 'Hello' }],
        })

      expect(response.status).toBe(200)
      expect(response.body.choices).toEqual([
        {
          index: 0,
          message: { role: 'assistant', content: 'Hello from bot' },
          finish_reason: 'stop',
        },
      ])
    } finally {
      sessionStore.destroy()
    }
  })

  it('malformed JSON body returns 400', async () => {
    const { app, sessionStore } = createTestContext()

    try {
      const response = await request(app)
        .post('/v1/chat/completions')
        .set('Authorization', 'Bearer test-webhook')
        .set('Content-Type', 'application/json')
        .send('{"model":"botpress",')

      expect(response.status).toBe(400)
      expect(response.body.error.message).toBe('Invalid JSON in request body')
    } finally {
      sessionStore.destroy()
    }
  })

  it('x-session-id header is echoed back in response', async () => {
    const { app, sessionStore } = createTestContext()

    try {
      const response = await request(app)
        .post('/v1/chat/completions')
        .set('Authorization', 'Bearer test-webhook')
        .set('x-session-id', 'session-123')
        .send({
          model: 'botpress',
          messages: [{ role: 'user', content: 'Hello' }],
        })

      expect(response.status).toBe(200)
      expect(response.headers['x-session-id']).toBe('session-123')
    } finally {
      sessionStore.destroy()
    }
  })

  it('x-session-id is returned even on validation errors', async () => {
    const { app, sessionStore } = createTestContext()

    try {
      const response = await request(app)
        .post('/v1/chat/completions')
        .set('Authorization', 'Bearer test-webhook')
        .set('x-session-id', 'session-123')
        .send({
          model: 'botpress',
          messages: [],
        })

      expect(response.status).toBe(400)
      expect(response.headers['x-session-id']).toBe('session-123')
    } finally {
      sessionStore.destroy()
    }
  })

  it('CORS headers are present', async () => {
    const { app, sessionStore } = createTestContext()

    try {
      const response = await request(app)
        .get('/health')

      expect(response.headers['access-control-allow-origin']).toBe('*')
      expect(response.headers['access-control-allow-methods']).toBe('GET, POST, OPTIONS')
      expect(response.headers['access-control-allow-headers']).toBe('Content-Type, Authorization, x-session-id')
      expect(response.headers['access-control-expose-headers']).toBe('x-session-id')
    } finally {
      sessionStore.destroy()
    }
  })

  it('OPTIONS request returns 204', async () => {
    const { app, sessionStore } = createTestContext()

    try {
      const response = await request(app)
        .options('/v1/chat/completions')

      expect(response.status).toBe(204)
      expect(response.text).toBe('')
    } finally {
      sessionStore.destroy()
    }
  })
})
