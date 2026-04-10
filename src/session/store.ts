import type { Session } from '../types'

export class SessionStore {
  private sessions = new Map<string, Session>()
  private cleanupTimer: ReturnType<typeof setInterval>

  constructor(private ttlMs: number) {
    this.cleanupTimer = setInterval(() => this.evictStale(), 300_000)
  }

  get(key: string): Session | undefined {
    const session = this.sessions.get(key)
    if (!session) return undefined
    if (Date.now() - session.lastAccessed > this.ttlMs) {
      this.sessions.delete(key)
      return undefined
    }
    session.lastAccessed = Date.now()
    return session
  }

  set(key: string, session: Session): void {
    session.lastAccessed = Date.now()
    this.sessions.set(key, session)
  }

  delete(key: string): void {
    this.sessions.delete(key)
  }

  private evictStale(): void {
    const now = Date.now()
    for (const [key, session] of this.sessions) {
      if (now - session.lastAccessed > this.ttlMs) {
        this.sessions.delete(key)
      }
    }
  }

  destroy(): void {
    clearInterval(this.cleanupTimer)
    this.sessions.clear()
  }
}
