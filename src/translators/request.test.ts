import { describe, expect, it } from 'vitest'
import { extractUserMessage } from './request'
import type { ChatMessage } from '../types'

describe('extractUserMessage', () => {
  it('returns last message content when last message is user role', () => {
    const messages: ChatMessage[] = [
      { role: 'assistant', content: 'Earlier reply' },
      { role: 'user', content: 'Latest user message' },
    ]

    expect(extractUserMessage(messages)).toBe('Latest user message')
  })

  it('throws when last message is assistant role', () => {
    const messages: ChatMessage[] = [
      { role: 'user', content: 'Question' },
      { role: 'assistant', content: 'Answer' },
    ]

    expect(() => extractUserMessage(messages)).toThrow('The last message must have role "user"')
  })

  it('throws when messages array is empty', () => {
    expect(() => extractUserMessage([])).toThrow('The last message must have role "user"')
  })

  it('prepends system messages as prefixed context', () => {
    const messages: ChatMessage[] = [
      { role: 'system', content: 'Follow the rules' },
      { role: 'user', content: 'Hi there' },
    ]

    expect(extractUserMessage(messages)).toBe('[System: Follow the rules]\n\nHi there')
  })

  it('handles multiple system messages joined with space', () => {
    const messages: ChatMessage[] = [
      { role: 'system', content: 'Be concise.' },
      { role: 'assistant', content: 'Previous reply' },
      { role: 'system', content: 'Use markdown.' },
      { role: 'user', content: 'Summarize this' },
    ]

    expect(extractUserMessage(messages)).toBe('[System: Be concise. Use markdown.]\n\nSummarize this')
  })

  it('works with system and user without assistant in between', () => {
    const messages: ChatMessage[] = [
      { role: 'system', content: 'Only answer with facts.' },
      { role: 'user', content: 'What is Botpress?' },
    ]

    expect(extractUserMessage(messages)).toBe('[System: Only answer with facts.]\n\nWhat is Botpress?')
  })
})
