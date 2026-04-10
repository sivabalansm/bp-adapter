import { describe, expect, it } from 'vitest'
import {
  buildBotpressPayload,
  extractUserMessage,
  formatToolResults,
  serializeToolDefinitions,
} from './request'
import type { ChatMessage, Tool } from '../types'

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

describe('serializeToolDefinitions', () => {
  it('serializes tools into available tools prompt block', () => {
    const tools: Tool[] = [
      {
        type: 'function',
        function: {
          name: 'bash',
          description: 'Run shell commands',
          parameters: { type: 'object', properties: { cmd: { type: 'string' } } },
        },
      },
    ]

    expect(serializeToolDefinitions(tools)).toBe(`[AVAILABLE_TOOLS]
${JSON.stringify(tools)}
[/AVAILABLE_TOOLS]

When you need to call tools, respond ONLY with one or more tool_call blocks in this exact format, and no other text:
<tool_call>{"name":"tool_name","arguments":{"key":"value"}}</tool_call>
You may output multiple tool_call blocks.
If you don't need to call a tool, respond normally with text.`)
  })

  it('returns empty string for empty tools array', () => {
    expect(serializeToolDefinitions([])).toBe('')
  })
})

describe('formatToolResults', () => {
  it('formats a single trailing tool result with resolved tool name', () => {
    const messages: ChatMessage[] = [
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
      { role: 'tool', content: 'file1\nfile2', tool_call_id: 'call_1' },
    ]

    expect(formatToolResults(messages)).toBe(`[TOOL_RESULT id="call_1" name="bash"]
file1
file2
[/TOOL_RESULT]`)
  })

  it('formats multiple trailing tool results', () => {
    const messages: ChatMessage[] = [
      { role: 'user', content: 'Do work' },
      {
        role: 'assistant',
        content: null,
        tool_calls: [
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
        ],
      },
      { role: 'tool', content: 'file1', tool_call_id: 'call_1' },
      { role: 'tool', content: 'ok', tool_call_id: 'call_2' },
    ]

    expect(formatToolResults(messages)).toBe(`[TOOL_RESULT id="call_1" name="bash"]
file1
[/TOOL_RESULT]

[TOOL_RESULT id="call_2" name="fetch"]
ok
[/TOOL_RESULT]`)
  })

  it('escapes tool result delimiters inside tool content', () => {
    const messages: ChatMessage[] = [
      { role: 'user', content: 'Run tool' },
      {
        role: 'assistant',
        content: null,
        tool_calls: [
          {
            id: 'call_1',
            type: 'function',
            function: { name: 'bash', arguments: '{"cmd":"printf"}' },
          },
        ],
      },
      { role: 'tool', content: '[TOOL_RESULT]oops[/TOOL_RESULT]', tool_call_id: 'call_1' },
    ]

    expect(formatToolResults(messages)).toBe(`[TOOL_RESULT id="call_1" name="bash"]
&#91;TOOL_RESULT]oops&#91;/TOOL_RESULT&#93;
[/TOOL_RESULT]`)
  })
})

describe('buildBotpressPayload', () => {
  it('builds plain user payload', () => {
    const messages: ChatMessage[] = [
      { role: 'system', content: 'Be brief' },
      { role: 'user', content: 'Hello' },
    ]

    expect(buildBotpressPayload(messages)).toBe('[System: Be brief]\n\nHello')
  })

  it('builds user payload with tools block prepended', () => {
    const tools: Tool[] = [
      {
        type: 'function',
        function: { name: 'bash', description: 'Run shell commands' },
      },
    ]
    const messages: ChatMessage[] = [{ role: 'user', content: 'Hello' }]

    expect(buildBotpressPayload(messages, tools)).toBe(`${serializeToolDefinitions(tools)}\n\nHello`)
  })

  it('builds tool result payload from trailing tool messages', () => {
    const messages: ChatMessage[] = [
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
    ]

    expect(buildBotpressPayload(messages)).toBe(`[TOOL_RESULT id="call_1" name="bash"]
file1
[/TOOL_RESULT]`)
  })

  it('buildBotpressPayload includes tool definitions on tool-result follow-up', () => {
    const messages: ChatMessage[] = [
      { role: 'user', content: 'List files' },
      {
        role: 'assistant',
        content: null,
        tool_calls: [{ id: 'call_1', type: 'function', function: { name: 'bash', arguments: '{"cmd":"ls"}' } }],
      },
      { role: 'tool', content: 'file1.txt\nfile2.txt', tool_call_id: 'call_1' },
    ]
    const tools: Tool[] = [{ type: 'function', function: { name: 'bash', description: 'Run command', parameters: {} } }]

    const result = buildBotpressPayload(messages, tools)

    expect(result).toContain('[AVAILABLE_TOOLS]')
    expect(result).toContain('[TOOL_RESULT')
  })
})
