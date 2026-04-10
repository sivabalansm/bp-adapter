import { describe, expect, it } from 'vitest'
import {
  buildCompletionResponse,
  buildStreamChunkContent,
  buildStreamChunkDone,
  buildStreamChunkRole,
  buildUsage,
  estimateTokens,
  formatSSEChunk,
  formatSSEDone,
  generateCompletionId,
} from './response'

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

  it('formatSSEChunk returns data line with json payload', () => {
    const chunk = buildStreamChunkContent('chatcmpl-1', 'botpress', 123, 'chunk')

    expect(formatSSEChunk(chunk)).toBe(`data: ${JSON.stringify(chunk)}\n\n`)
  })

  it('formatSSEDone returns done sentinel', () => {
    expect(formatSSEDone()).toBe('data: [DONE]\n\n')
  })
})
