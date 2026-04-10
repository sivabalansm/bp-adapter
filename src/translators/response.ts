import { v4 as uuidv4 } from 'uuid'
import type {
  ToolCall,
  ChatCompletionResponse,
  ChatCompletionChunk,
  StreamToolCallDelta,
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

export function parseToolCalls(text: string): { toolCalls: ToolCall[] } | null {
  const toolCallPattern = /<tool_call>([\s\S]*?)<\/tool_call>/g
  const toolCalls: ToolCall[] = []

  for (const match of text.matchAll(toolCallPattern)) {
    try {
      const parsed = JSON.parse(match[1]) as { name?: unknown; arguments?: unknown }
      if (typeof parsed.name !== 'string') {
        continue
      }

      toolCalls.push({
        id: `call_${uuidv4()}`,
        type: 'function',
        function: {
          name: parsed.name,
          arguments: typeof parsed.arguments === 'string'
            ? parsed.arguments
            : JSON.stringify(parsed.arguments ?? {}),
        },
      })
    } catch {
      continue
    }
  }

  return toolCalls.length > 0 ? { toolCalls } : null
}

export function buildToolCallResponse(
  toolCalls: ToolCall[],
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
        message: { role: 'assistant', content: null, tool_calls: toolCalls },
        finish_reason: 'tool_calls',
      },
    ],
    usage: buildUsage(promptText, JSON.stringify(toolCalls)),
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

export function buildStreamChunkToolCalls(
  id: string,
  model: string,
  created: number,
  toolCalls: ToolCall[]
): ChatCompletionChunk {
  const deltas: StreamToolCallDelta[] = toolCalls.map((toolCall, index) => ({
    index,
    id: toolCall.id,
    type: 'function',
    function: {
      name: toolCall.function.name,
      arguments: toolCall.function.arguments,
    },
  }))

  return {
    id,
    object: 'chat.completion.chunk',
    created,
    model,
    choices: [{ index: 0, delta: { tool_calls: deltas }, finish_reason: null }],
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

export function buildStreamChunkToolCallDone(
  id: string,
  model: string,
  created: number
): ChatCompletionChunk {
  return {
    id,
    object: 'chat.completion.chunk',
    created,
    model,
    choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }],
  }
}

export function formatSSEChunk(chunk: ChatCompletionChunk): string {
  return `data: ${JSON.stringify(chunk)}\n\n`
}

export function formatSSEDone(): string {
  return 'data: [DONE]\n\n'
}
