import { v4 as uuidv4 } from 'uuid'
import type {
  ChatCompletionResponse,
  ChatCompletionChunk,
  Usage,
} from '../types'

export function generateCompletionId(): string {
  return `chatcmpl-${uuidv4().replace(/-/g, '').slice(0, 24)}`
}

export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4)
}

export function buildUsage(promptText: string, completionText: string): Usage {
  const promptTokens = estimateTokens(promptText)
  const completionTokens = estimateTokens(completionText)
  return {
    prompt_tokens: promptTokens,
    completion_tokens: completionTokens,
    total_tokens: promptTokens + completionTokens,
  }
}

export function buildCompletionResponse(
  botText: string,
  model: string,
  promptText: string
): ChatCompletionResponse {
  return {
    id: generateCompletionId(),
    object: 'chat.completion',
    created: Math.floor(Date.now() / 1000),
    model,
    choices: [
      {
        index: 0,
        message: { role: 'assistant', content: botText },
        finish_reason: 'stop',
      },
    ],
    usage: buildUsage(promptText, botText),
  }
}

export function buildStreamChunkRole(
  id: string,
  model: string,
  created: number
): ChatCompletionChunk {
  return {
    id,
    object: 'chat.completion.chunk',
    created,
    model,
    choices: [
      { index: 0, delta: { role: 'assistant', content: '' }, finish_reason: null },
    ],
  }
}

export function buildStreamChunkContent(
  id: string,
  model: string,
  created: number,
  content: string
): ChatCompletionChunk {
  return {
    id,
    object: 'chat.completion.chunk',
    created,
    model,
    choices: [{ index: 0, delta: { content }, finish_reason: null }],
  }
}

export function buildStreamChunkDone(
  id: string,
  model: string,
  created: number
): ChatCompletionChunk {
  return {
    id,
    object: 'chat.completion.chunk',
    created,
    model,
    choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
  }
}

export function formatSSEChunk(chunk: ChatCompletionChunk): string {
  return `data: ${JSON.stringify(chunk)}\n\n`
}

export function formatSSEDone(): string {
  return 'data: [DONE]\n\n'
}
