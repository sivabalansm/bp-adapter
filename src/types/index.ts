export interface ChatMessage {
  role: 'system' | 'user' | 'assistant'
  content: string
}

export interface ChatCompletionRequest {
  model: string
  messages: ChatMessage[]
  stream?: boolean
  temperature?: number
  top_p?: number
  n?: number
  max_tokens?: number
  max_completion_tokens?: number
  frequency_penalty?: number
  presence_penalty?: number
  stop?: string | string[] | null
  user?: string
}

export interface ChatCompletionResponse {
  id: string
  object: 'chat.completion'
  created: number
  model: string
  choices: ChatCompletionChoice[]
  usage: Usage
}

export interface ChatCompletionChoice {
  index: number
  message: ChatMessage
  finish_reason: 'stop' | 'length'
}

export interface ChatCompletionChunk {
  id: string
  object: 'chat.completion.chunk'
  created: number
  model: string
  choices: ChatCompletionChunkChoice[]
}

export interface ChatCompletionChunkChoice {
  index: number
  delta: Partial<ChatMessage>
  finish_reason: 'stop' | null
}

export interface Usage {
  prompt_tokens: number
  completion_tokens: number
  total_tokens: number
}

export interface OpenAIErrorBody {
  error: {
    message: string
    type: string
    param: string | null
    code: string | null
  }
}

export interface ModelObject {
  id: string
  object: 'model'
  created: number
  owned_by: string
}

export interface ModelsResponse {
  object: 'list'
  data: ModelObject[]
}

export interface Session {
  conversationId: string
  userId: string
  userKey: string
  webhookId: string
  lastAccessed: number
}

export interface AppConfig {
  port: number
  botpressWebhookId: string
  botpressEncryptionKey: string | undefined
  sessionTtlMs: number
}

export interface ResolvedAuth {
  webhookId: string
  encryptionKey: string | undefined
}
