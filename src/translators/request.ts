import type { ChatMessage, Tool } from '../types'

export function extractUserMessage(messages: ChatMessage[]): string {
  const lastMsg = messages[messages.length - 1]
  if (!lastMsg || lastMsg.role !== 'user') {
    throw new Error('The last message must have role "user"')
  }
  const userMessage = lastMsg.content ?? ''

  const systemParts: string[] = []
  for (const msg of messages) {
    if (msg.role === 'system' && typeof msg.content === 'string') {
      systemParts.push(msg.content)
    }
  }

  if (systemParts.length > 0) {
    return `[System: ${systemParts.join(' ')}]\n\n${userMessage}`
  }

  return userMessage
}

export function serializeToolDefinitions(tools: Tool[]): string {
  if (tools.length === 0) {
    return ''
  }

  return `[AVAILABLE_TOOLS]
${JSON.stringify(tools)}
[/AVAILABLE_TOOLS]

When you need to call tools, respond ONLY with one or more tool_call blocks in this exact format, and no other text:
<tool_call>{"name":"tool_name","arguments":{"key":"value"}}</tool_call>
You may output multiple tool_call blocks.
If you don't need to call a tool, respond normally with text.`
}

function resolveToolName(messages: ChatMessage[], toolIndex: number, toolCallId: string | undefined): string | null {
  for (let i = toolIndex - 1; i >= 0; i--) {
    const message = messages[i]
    if (message.role !== 'assistant') {
      continue
    }

    if (!toolCallId || !message.tool_calls) {
      return null
    }

    const matchingToolCall = message.tool_calls.find((toolCall) => toolCall.id === toolCallId)
    return matchingToolCall?.function.name ?? null
  }

  return null
}

export function formatToolResults(messages: ChatMessage[]): string {
  const trailingToolMessages: Array<{ message: ChatMessage; index: number }> = []

  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role !== 'tool') {
      break
    }

    trailingToolMessages.unshift({ message: messages[i], index: i })
  }

  return trailingToolMessages
    .map(({ message, index }) => {
      const toolName = resolveToolName(messages, index, message.tool_call_id)
      const nameAttribute = toolName ? ` name="${toolName}"` : ''
      const content = (message.content ?? '')
        .replace(/\[TOOL_RESULT/g, '&#91;TOOL_RESULT')
        .replace(/\[\/TOOL_RESULT\]/g, '&#91;/TOOL_RESULT&#93;')

      return `[TOOL_RESULT id="${message.tool_call_id ?? ''}"${nameAttribute}]
${content}
[/TOOL_RESULT]`
    })
    .join('\n\n')
}

export function buildBotpressPayload(messages: ChatMessage[], tools?: Tool[]): string {
  const lastMessage = messages[messages.length - 1]

  if (!lastMessage) {
    throw new Error('The last message must have role "user"')
  }

  if (lastMessage.role === 'tool') {
    const toolDefinitions = serializeToolDefinitions(tools ?? [])
    const toolResults = formatToolResults(messages)
    return toolDefinitions ? `${toolDefinitions}\n\n${toolResults}` : toolResults
  }

  if (lastMessage.role === 'user') {
    const toolDefinitions = serializeToolDefinitions(tools ?? [])
    const userMessage = extractUserMessage(messages)
    return toolDefinitions ? `${toolDefinitions}\n\n${userMessage}` : userMessage
  }

  throw new Error('The last message must have role "user"')
}
