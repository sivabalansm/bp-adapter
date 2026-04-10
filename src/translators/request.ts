import type { ChatMessage } from '../types'

export function extractUserMessage(messages: ChatMessage[]): string {
  const lastMsg = messages[messages.length - 1]
  if (!lastMsg || lastMsg.role !== 'user') {
    throw new Error('The last message must have role "user"')
  }
  const userMessage = lastMsg.content

  const systemParts: string[] = []
  for (const msg of messages) {
    if (msg.role === 'system') {
      systemParts.push(msg.content)
    }
  }

  if (systemParts.length > 0) {
    return `[System: ${systemParts.join(' ')}]\n\n${userMessage}`
  }

  return userMessage
}
