import { describe, expect, it } from 'vitest'
import {
  buildCompletionResponse,
  buildStreamChunkContent,
  buildStreamChunkDone,
  buildStreamChunkRole,
  buildStreamChunkToolCallDone,
  buildStreamChunkToolCalls,
  buildToolCallResponse,
  buildUsage,
  estimateTokens,
  formatSSEChunk,
  formatSSEDone,
  generateCompletionId,
  parseToolCalls,
} from './response'
import type { ToolCall } from '../types'

describe('response translators', () => {
  it('generateCompletionId returns chatcmpl prefix with 24 char suffix', () => {
    const id = generateCompletionId()

    expect(id).toMatch(/^chatcmpl-[a-f0-9]{24}$/)
  })

  it('estimateTokens returns ceil(length/4)', () => {
    expect(estimateTokens('abcdefghij')).toBe(3)
  })

  it('buildUsage returns correct prompt completion and total tokens', () => {
    expect(buildUsage('12345678', '12345')).toEqual({
      prompt_tokens: 2,
      completion_tokens: 2,
      total_tokens: 4,
    })
  })

  it('buildCompletionResponse returns correct OpenAI completion shape', () => {
    const response = buildCompletionResponse('Hello from bot', 'botpress', 'Hello')

    expect(response.id).toMatch(/^chatcmpl-[a-f0-9]{24}$/)
    expect(response.object).toBe('chat.completion')
    expect(response.created).toBeTypeOf('number')
    expect(response.model).toBe('botpress')
    expect(response.choices).toEqual([
      {
        index: 0,
        message: { role: 'assistant', content: 'Hello from bot' },
        finish_reason: 'stop',
      },
    ])
    expect(response.usage).toEqual({
      prompt_tokens: 2,
      completion_tokens: 4,
      total_tokens: 6,
    })
  })

  it('parseToolCalls returns null when no tool call tags exist', () => {
    expect(parseToolCalls('plain text')).toBeNull()
  })

  it('parseToolCalls parses a single tool call', () => {
    const parsed = parseToolCalls('<tool_call>{"name":"bash","arguments":{"cmd":"ls"}}</tool_call>')

    expect(parsed).not.toBeNull()
    expect(parsed?.toolCalls).toHaveLength(1)
    expect(parsed?.toolCalls[0]).toMatchObject({
      id: expect.stringMatching(/^call_/),
      type: 'function',
      function: {
        name: 'bash',
        arguments: '{"cmd":"ls"}',
      },
    })
  })

  it('parseToolCalls parses multiple tool calls', () => {
    const parsed = parseToolCalls([
      '<tool_call>{"name":"bash","arguments":{"cmd":"ls"}}</tool_call>',
      '<tool_call>{"name":"fetch","arguments":"https://example.com"}</tool_call>',
    ].join('\n'))

    expect(parsed?.toolCalls).toHaveLength(2)
    expect(parsed?.toolCalls.map((toolCall) => toolCall.function.name)).toEqual(['bash', 'fetch'])
  })

  it('parseToolCalls skips malformed json blocks', () => {
    const parsed = parseToolCalls([
      '<tool_call>{bad json}</tool_call>',
      '<tool_call>{"name":"bash","arguments":{"cmd":"pwd"}}</tool_call>',
    ].join('\n'))

    expect(parsed?.toolCalls).toHaveLength(1)
    expect(parsed?.toolCalls[0].function).toEqual({
      name: 'bash',
      arguments: '{"cmd":"pwd"}',
    })
  })

  it('parseToolCalls works with surrounding text', () => {
    const parsed = parseToolCalls('Before <tool_call>{"name":"bash","arguments":{"cmd":"ls"}}</tool_call> after')

    expect(parsed?.toolCalls).toHaveLength(1)
    expect(parsed?.toolCalls[0].function.name).toBe('bash')
  })

  it('buildToolCallResponse returns tool call completion shape', () => {
    const toolCalls: ToolCall[] = [
      {
        id: 'call_1',
        type: 'function',
        function: { name: 'bash', arguments: '{"cmd":"ls"}' },
      },
    ]

    const response = buildToolCallResponse(toolCalls, 'botpress', 'Hello')

    expect(response.id).toMatch(/^chatcmpl-[a-f0-9]{24}$/)
    expect(response.object).toBe('chat.completion')
    expect(response.model).toBe('botpress')
    expect(response.choices).toEqual([
      {
        index: 0,
        message: { role: 'assistant', content: null, tool_calls: toolCalls },
        finish_reason: 'tool_calls',
      },
    ])
  })

  it('buildStreamChunkRole returns role delta and null finish reason', () => {
    expect(buildStreamChunkRole('chatcmpl-1', 'botpress', 123)).toEqual({
      id: 'chatcmpl-1',
      object: 'chat.completion.chunk',
      created: 123,
      model: 'botpress',
      choices: [
        {
          index: 0,
          delta: { role: 'assistant', content: '' },
          finish_reason: null,
        },
      ],
    })
  })

  it('buildStreamChunkContent returns content delta and null finish reason', () => {
    expect(buildStreamChunkContent('chatcmpl-1', 'botpress', 123, 'chunk')).toEqual({
      id: 'chatcmpl-1',
      object: 'chat.completion.chunk',
      created: 123,
      model: 'botpress',
      choices: [
        {
          index: 0,
          delta: { content: 'chunk' },
          finish_reason: null,
        },
      ],
    })
  })

  it('buildStreamChunkDone returns empty delta with stop finish reason', () => {
    expect(buildStreamChunkDone('chatcmpl-1', 'botpress', 123)).toEqual({
      id: 'chatcmpl-1',
      object: 'chat.completion.chunk',
      created: 123,
      model: 'botpress',
      choices: [
        {
          index: 0,
          delta: {},
          finish_reason: 'stop',
        },
      ],
    })
  })

  it('buildStreamChunkToolCalls returns tool call deltas', () => {
    const toolCalls: ToolCall[] = [
      {
        id: 'call_1',
        type: 'function',
        function: { name: 'bash', arguments: '{"cmd":"ls"}' },
      },
      {
        id: 'call_2',
        type: 'function',
        function: { name: 'fetch', arguments: '{"url":"https://example.com"}' },
      },
    ]

    expect(buildStreamChunkToolCalls('chatcmpl-1', 'botpress', 123, toolCalls)).toEqual({
      id: 'chatcmpl-1',
      object: 'chat.completion.chunk',
      created: 123,
      model: 'botpress',
      choices: [
        {
          index: 0,
          delta: {
            tool_calls: [
              {
                index: 0,
                id: 'call_1',
                type: 'function',
                function: { name: 'bash', arguments: '{"cmd":"ls"}' },
              },
              {
                index: 1,
                id: 'call_2',
                type: 'function',
                function: { name: 'fetch', arguments: '{"url":"https://example.com"}' },
              },
            ],
          },
          finish_reason: null,
        },
      ],
    })
  })

  it('buildStreamChunkToolCallDone returns tool_calls finish reason', () => {
    expect(buildStreamChunkToolCallDone('chatcmpl-1', 'botpress', 123)).toEqual({
      id: 'chatcmpl-1',
      object: 'chat.completion.chunk',
      created: 123,
      model: 'botpress',
      choices: [
        {
          index: 0,
          delta: {},
          finish_reason: 'tool_calls',
        },
      ],
    })
  })

  it('formatSSEChunk returns data line with json payload', () => {
    const chunk = buildStreamChunkContent('chatcmpl-1', 'botpress', 123, 'chunk')

    expect(formatSSEChunk(chunk)).toBe(`data: ${JSON.stringify(chunk)}\n\n`)
  })

  it('formatSSEDone returns done sentinel', () => {
    expect(formatSSEDone()).toBe('data: [DONE]\n\n')
  })
})
