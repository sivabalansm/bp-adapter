import { Client } from '@botpress/chat'
import { v4 as uuidv4 } from 'uuid'
import type { Session } from '../types'
import { SessionStore } from '../session/store'

type BpClient = Awaited<ReturnType<typeof Client.connect>>

interface MessageCreatedData {
  userId: string
  isBot: boolean
  payload: Record<string, unknown>
}

const DEFAULT_RESPONSE_TIMEOUT_MS = 30_000
const STREAM_IDLE_TIMEOUT_MS = 3_000

export class BotpressService {
  private sessionLocks = new Map<string, Promise<unknown>>()
  private sessionCreationLocks = new Map<string, Promise<{ session: Session; isNew: boolean }>>()

  constructor(private sessionStore: SessionStore) {}

  async getOrCreateSession(
    sessionKey: string,
    webhookId: string,
    encryptionKey?: string
  ): Promise<{ session: Session; isNew: boolean }> {
    const storeKey = `${sessionKey}:${webhookId}`

    const existing = this.sessionStore.get(storeKey)
    if (existing) {
      return { session: existing, isNew: false }
    }

    const pendingCreation = this.sessionCreationLocks.get(storeKey)
    if (pendingCreation) {
      return pendingCreation
    }

    const creation = this.createNewSession(storeKey, webhookId, encryptionKey)
    this.sessionCreationLocks.set(storeKey, creation)

    try {
      return await creation
    } finally {
      this.sessionCreationLocks.delete(storeKey)
    }
  }

  private async createNewSession(
    storeKey: string,
    webhookId: string,
    encryptionKey?: string
  ): Promise<{ session: Session; isNew: boolean }> {
    const userId = uuidv4()
    const connectOptions: { webhookId: string; userId: string; encryptionKey?: string } = {
      webhookId,
      userId,
    }
    if (encryptionKey) {
      connectOptions.encryptionKey = encryptionKey
    }

    const client = await Client.connect(connectOptions)
    const { conversation } = await client.createConversation({})

    const session: Session = {
      conversationId: conversation.id,
      userId: client.user.id,
      userKey: client.user.key,
      webhookId,
      lastAccessed: Date.now(),
    }

    this.sessionStore.set(storeKey, session)
    return { session, isNew: true }
  }

  async sendAndWaitForResponse(
    session: Session,
    text: string,
    webhookId: string,
    timeoutMs: number = DEFAULT_RESPONSE_TIMEOUT_MS
  ): Promise<string> {
    return this.withSessionLock(session.conversationId, async () => {
      const client = await this.reconnectClient(session, webhookId)
      const listener = await client.listenConversation({ id: session.conversationId })

      try {
        return await new Promise<string>((resolve, reject) => {
          const collectedTexts: string[] = []
          let idleTimer: ReturnType<typeof setTimeout> | undefined
          let receivedFirst = false

          const startIdleTimer = () => {
            clearTimeout(idleTimer)
            idleTimer = setTimeout(() => {
              finish()
              if (collectedTexts.length > 0) {
                resolve(collectedTexts.join('\n'))
              } else {
                reject(new Error('Timeout waiting for bot response'))
              }
            }, STREAM_IDLE_TIMEOUT_MS)
          }

          const absoluteTimeout = setTimeout(() => {
            finish()
            if (collectedTexts.length > 0) {
              resolve(collectedTexts.join('\n'))
            } else {
              reject(new Error('Timeout waiting for bot response'))
            }
          }, timeoutMs)

          const onMessage = (ev: MessageCreatedData) => {
            if (!ev.isBot) return
            const payloadText = extractTextFromPayload(ev.payload)
            if (payloadText) {
              collectedTexts.push(payloadText)
              receivedFirst = true
              startIdleTimer()
            }
          }

          const onError = (err: Error) => {
            finish()
            reject(err)
          }

          const finish = () => {
            clearTimeout(idleTimer)
            clearTimeout(absoluteTimeout)
            listener.off('message_created', onMessage)
            listener.off('error', onError)
          }

          listener.on('message_created', onMessage)
          listener.on('error', onError)

          void receivedFirst

          client
            .createMessage({
              conversationId: session.conversationId,
              payload: { type: 'text', text },
            })
            .catch((err: Error) => {
              finish()
              reject(err)
            })
        })
      } finally {
        await listener.disconnect()
      }
    })
  }

  async sendAndStreamResponse(
    session: Session,
    text: string,
    webhookId: string,
    onChunk: (text: string) => void,
    onDone: () => void,
    onError: (err: Error) => void
  ): Promise<void> {
    await this.withSessionLock(session.conversationId, async () => {
      const client = await this.reconnectClient(session, webhookId)
      const listener = await client.listenConversation({ id: session.conversationId })

      return new Promise<void>((resolve) => {
        let idleTimer: ReturnType<typeof setTimeout> | undefined
        let receivedFirst = false

        const startIdleTimer = () => {
          clearTimeout(idleTimer)
          idleTimer = setTimeout(() => {
            cleanup()
            onDone()
            resolve()
          }, STREAM_IDLE_TIMEOUT_MS)
        }

        const absoluteTimeout = setTimeout(() => {
          cleanup()
          if (receivedFirst) {
            onDone()
          } else {
            onError(new Error('Timeout waiting for bot response'))
          }
          resolve()
        }, DEFAULT_RESPONSE_TIMEOUT_MS)

        const cleanup = () => {
          clearTimeout(idleTimer)
          clearTimeout(absoluteTimeout)
          listener.off('message_created', onMessage)
          listener.off('error', onListenerError)
          listener.disconnect().catch(() => {})
        }

        const onMessage = (ev: MessageCreatedData) => {
          if (!ev.isBot) return
          const payloadText = extractTextFromPayload(ev.payload)
          if (payloadText) {
            receivedFirst = true
            onChunk(payloadText)
            startIdleTimer()
          }
        }

        const onListenerError = (err: Error) => {
          cleanup()
          onError(err)
          resolve()
        }

        listener.on('message_created', onMessage)
        listener.on('error', onListenerError)

        client
          .createMessage({
            conversationId: session.conversationId,
            payload: { type: 'text', text },
          })
          .catch((err) => {
            cleanup()
            onError(err instanceof Error ? err : new Error(String(err)))
            resolve()
          })
      })
    })
  }

  private async withSessionLock<T>(
    conversationId: string,
    fn: () => Promise<T>
  ): Promise<T> {
    const prev = this.sessionLocks.get(conversationId) ?? Promise.resolve()
    const current = prev.then(fn, fn)
    this.sessionLocks.set(conversationId, current)
    try {
      return await current
    } finally {
      if (this.sessionLocks.get(conversationId) === current) {
        this.sessionLocks.delete(conversationId)
      }
    }
  }

  private async reconnectClient(
    session: Session,
    webhookId: string
  ): Promise<BpClient> {
    return Client.connect({
      webhookId,
      userKey: session.userKey,
    })
  }
}

function extractTextFromPayload(payload: Record<string, unknown>): string | null {
  if (typeof payload.text === 'string') return payload.text
  if (typeof payload.markdown === 'string') return payload.markdown
  if (typeof payload.title === 'string') return payload.title
  return null
}
