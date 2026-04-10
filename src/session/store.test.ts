import { afterEach, describe, expect, it } from 'vitest'
import { SessionStore } from './store'
import type { Session } from '../types'

function createSession(id: string): Session {
  return {
    conversationId: `conversation-${id}`,
    userId: `user-${id}`,
    userKey: `key-${id}`,
    webhookId: `webhook-${id}`,
    lastAccessed: 0,
  }
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

describe('SessionStore', () => {
  const stores: SessionStore[] = []

  afterEach(() => {
    while (stores.length > 0) {
      stores.pop()?.destroy()
    }
  })

  it('get returns undefined for missing key', () => {
    const store = new SessionStore(1_000)
    stores.push(store)

    expect(store.get('missing')).toBeUndefined()
  })

  it('set then get returns session', () => {
    const store = new SessionStore(1_000)
    stores.push(store)
    const session = createSession('one')

    store.set('session-1', session)

    expect(store.get('session-1')).toEqual({ ...session, lastAccessed: expect.any(Number) })
  })

  it('get returns undefined for expired session', async () => {
    const store = new SessionStore(50)
    stores.push(store)

    store.set('session-1', createSession('one'))
    await wait(70)

    expect(store.get('session-1')).toBeUndefined()
  })

  it('delete removes session', () => {
    const store = new SessionStore(1_000)
    stores.push(store)

    store.set('session-1', createSession('one'))
    store.delete('session-1')

    expect(store.get('session-1')).toBeUndefined()
  })

  it('destroy clears all sessions', () => {
    const store = new SessionStore(1_000)
    stores.push(store)

    store.set('session-1', createSession('one'))
    store.set('session-2', createSession('two'))
    store.destroy()

    expect(store.get('session-1')).toBeUndefined()
    expect(store.get('session-2')).toBeUndefined()
  })

  it('multiple sessions are independent', () => {
    const store = new SessionStore(1_000)
    stores.push(store)
    const first = createSession('one')
    const second = createSession('two')

    store.set('session-1', first)
    store.set('session-2', second)
    store.delete('session-1')

    expect(store.get('session-1')).toBeUndefined()
    expect(store.get('session-2')).toEqual({ ...second, lastAccessed: expect.any(Number) })
  })
})
