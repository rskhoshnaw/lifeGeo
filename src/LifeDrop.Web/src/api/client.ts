// Client for the LifeDrop API used by the web panel (plan step 1.16).
// The access token lives only in memory. The refresh token is kept in the browser (sessionStorage, or localStorage when the user chose to stay signed in; see
// sessionStore.ts), so a page reload stays signed in. Refresh tokens rotate on every use (server rule), and
// concurrent requests share a single refresh.

import { browserSessionStore, SessionStore } from './sessionStore.ts'

export interface TokenResponse {
  accessToken: string
  refreshToken: string
  tokenType: string
  expiresAt: string
  refreshExpiresAt: string
}

export type LoginError = 'invalid_credentials' | 'device_only' | 'suspended' | 'locked' | 'too_many_attempts' | 'network' | 'server'

export class LoginFailed extends Error {
  readonly reason: LoginError
  constructor(reason: LoginError) {
    super(reason)
    this.reason = reason
  }
}

export class SessionExpired extends Error {
  constructor() {
    super('session_expired')
  }
}

const RefreshKey = 'lifedrop.refresh'
const AccountKey = 'lifedrop.account'

export interface Account {
  tenantCode: string
  email: string
}

export interface CompanyProfile {
  industry: string
  hiddenModules: string[]
  texts: Record<string, Partial<Record<'ckb' | 'ar' | 'en' | 'tr' | 'fa', string>>>
}

async function problemCode(response: Response): Promise<string | undefined> {
  try {
    return ((await response.clone().json()) as { code?: string }).code
  } catch {
    return undefined
  }
}

const isSuspended = async (response: Response) => (await problemCode(response)) === 'COMPANY_SUSPENDED'

/** online: null before the first answer. at: when the server last answered. */
export interface Connection { online: boolean | null; at: number | null }

export class ApiClient {
  private readonly baseUrl: string
  private readonly fetcher: typeof fetch
  private readonly storage: Storage
  private accessToken: string | null = null
  private refreshing: Promise<boolean> | null = null
  private suspended = false
  private reachable: Connection = { online: null, at: null }
  private readonly connectionListeners = new Set<() => void>()
  private readonly suspendedListeners = new Set<(suspended: boolean) => void>()
  private readonly listeners = new Set<() => void>()

  constructor(baseUrl: string, fetcher: typeof fetch = (...args) => fetch(...args), storage: Storage = browserSessionStore()) {
    this.baseUrl = baseUrl.replace(/\/+$/, '')
    this.fetcher = fetcher
    this.storage = storage
    this.listenToOtherTabs()
  }

  // Tabs of the panel (a customer file opens in a new tab) must not each rotate the refresh token alone: the server would see the older copy as a replay and end the
  // sign-in. So a tab that stored a new refresh token tells the others, who keep the same one; a tab that signed out signs the others out.
  private channel: BroadcastChannel | null = null
  private listenToOtherTabs() {
    if (typeof BroadcastChannel === 'undefined') return
    try {
      this.channel = new BroadcastChannel('lifedrop-session')
      this.channel.onmessage = (event: MessageEvent<{ type: string; token?: string }>) => {
        const message = event.data
        if (message?.type === 'refresh' && message.token && this.storage.getItem(RefreshKey) !== null) this.storage.setItem(RefreshKey, message.token)
        else if (message?.type === 'signout' && this.storage.getItem(RefreshKey) !== null) this.clear(false)
      }
    } catch {
      this.channel = null
    }
  }

  // "Stay signed in" (plan step 5.2b): keep the sign-in in this browser until the user signs out instead of until the tab closes.
  setStayLoggedIn(on: boolean): void {
    if (this.storage instanceof SessionStore) this.storage.setPersistent(on)
  }

  get account(): Account | null {
    const text = this.storage.getItem(AccountKey)
    if (!text || !this.storage.getItem(RefreshKey)) return null
    try {
      return JSON.parse(text) as Account
    } catch {
      return null
    }
  }

  // Called when the session ends (logout or a refresh the server refused).
  onSignedOut(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  async login(tenantCode: string, email: string, password: string): Promise<Account> {
    let response: Response
    try {
      response = await this.fetcher(`${this.baseUrl}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tenantCode, email, password }),
      })
    } catch {
      throw new LoginFailed('network')
    }
    if (response.status === 401 || response.status === 400) throw new LoginFailed('invalid_credentials')
    // Field roles must sign in from their approved phone (device binding); the panel has no device.
    if (response.status === 403) throw new LoginFailed((await isSuspended(response)) ? 'suspended' : 'device_only')
    if (response.status === 429) throw new LoginFailed((await problemCode(response)) === 'ACCOUNT_LOCKED' ? 'locked' : 'too_many_attempts')
    if (!response.ok) throw new LoginFailed('server')
    const tokens = (await response.json()) as TokenResponse
    const account = { tenantCode, email }
    this.store(tokens)
    this.storage.setItem(AccountKey, JSON.stringify(account))
    return account
  }

  async logout(): Promise<void> {
    const token = this.accessToken
    if (token) {
      try {
        await this.fetcher(`${this.baseUrl}/auth/logout`, { method: 'POST', headers: { Authorization: `Bearer ${token}` } })
      } catch {
        // Signed out locally anyway; the session expires on the server.
      }
    }
    this.clear()
  }

  // Authorized request. On 401 the session is refreshed once and the request repeated; if the refresh fails
  // the user is signed out.
  // Address of a file served without a login (a product photo), for an <img src>.
  publicUrl(path: string): string {
    return `${this.baseUrl}${path}`
  }

  async request(path: string, init: RequestInit = {}): Promise<Response> {
    if (!this.accessToken && !(await this.refresh())) throw new SessionExpired()
    let response = await this.send(path, init)
    if (response.status !== 401) return response
    if (!(await this.refresh())) throw new SessionExpired()
    response = await this.send(path, init)
    if (response.status === 401) {
      this.clear()
      throw new SessionExpired()
    }
    return response
  }

  /** A question that needs no sign-in: what stands behind the secret address of a paper (plan step 5.171). */
  postPublic(path: string, body: unknown): Promise<Response> {
    return this.fetcher(`${this.baseUrl}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  }

  /** Industry, the parts the company switched off and its own wording, from the public company directory (plan step 4.48); any failure means the defaults. */
  async companyProfile(tenantCode: string): Promise<CompanyProfile> {
    const none: CompanyProfile = { industry: 'pharma', hiddenModules: [], texts: {} }
    try {
      const response = await this.fetcher(`${this.baseUrl}/company-config/${encodeURIComponent(tenantCode.toLowerCase())}`)
      if (!response.ok) return none
      const body = (await response.json()) as { industry?: string; hiddenModules?: string[]; texts?: CompanyProfile['texts'] }
      return { industry: body.industry === 'food' ? 'food' : 'pharma', hiddenModules: Array.isArray(body.hiddenModules) ? body.hiddenModules : [], texts: body.texts ?? {} }
    } catch {
      return none
    }
  }

  /** Wording profile of the company ("food" or "pharma"), read from the public company directory; any failure means the default wording. */
  async industry(tenantCode: string): Promise<string> {
    try {
      const response = await this.fetcher(`${this.baseUrl}/company-config/${encodeURIComponent(tenantCode.toLowerCase())}`)
      if (!response.ok) return 'pharma'
      const body = (await response.json()) as { industry?: string }
      return body.industry === 'food' ? 'food' : 'pharma'
    } catch {
      return 'pharma'
    }
  }

  /** Whether the last request reached the server, and when one last did (the "Synced" mark of the top bar). */
  get connection(): Connection {
    return this.reachable
  }
  onConnection(listener: () => void): () => void {
    this.connectionListeners.add(listener)
    return () => this.connectionListeners.delete(listener)
  }
  // 502 and 504 come from the proxy in front of a server that does not answer (a 503 is an answer of the API itself).
  private async reach(call: () => Promise<Response>): Promise<Response> {
    try {
      const response = await call()
      this.setReachable(response.status !== 502 && response.status !== 504)
      return response
    } catch (e) {
      this.setReachable(false)
      throw e
    }
  }
  private setReachable(online: boolean) {
    const at = online ? Date.now() : this.reachable.at
    if (this.reachable.online === online && (at ?? 0) - (this.reachable.at ?? 0) < 30_000) return   // no new drawing for every request
    this.reachable = { online, at }
    this.connectionListeners.forEach((listener) => listener())
  }

  private send(path: string, init: RequestInit): Promise<Response> {
    const headers = new Headers(init.headers)
    headers.set('Authorization', `Bearer ${this.accessToken}`)
    return this.reach(() => this.fetcher(`${this.baseUrl}${path}`, { ...init, headers }))
  }

  private refresh(): Promise<boolean> {
    this.refreshing ??= this.doRefresh().finally(() => {
      this.refreshing = null
    })
    return this.refreshing
  }

  // One refresh at a time across all tabs of this browser (Web Locks): two tabs using the same refresh token would make the server see a replay. The token is read inside the lock,
  // so a tab that waited uses the token the other tab just stored.
  private doRefresh(): Promise<boolean> {
    const locks = (globalThis.navigator as { locks?: { request<T>(name: string, callback: () => Promise<T>): Promise<T> } } | undefined)?.locks
    return locks ? locks.request('lifedrop-refresh', () => this.refreshOnce()) : this.refreshOnce()
  }

  private async refreshOnce(): Promise<boolean> {
    const refreshToken = this.storage.getItem(RefreshKey)
    if (!refreshToken) return false
    let response: Response
    try {
      response = await this.reach(() => this.fetcher(`${this.baseUrl}/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken }),
      }))
    } catch {
      return false // offline: keep the refresh token for the next try
    }
    if (response.status === 403 && (await isSuspended(response))) {
      // Company access is stopped (plan step 5.121): keep the sign-in, so work continues when the company is switched on again.
      this.setSuspended(true)
      return false
    }
    if (!response.ok) {
      // Only an answer that says the token is no good ends the session. A server that is restarting (502/503), a busy one (429) or a hiccup (5xx) must not sign out a screen
      // that stays on for days (the TV): the refresh token is kept and the next poll tries again.
      if (response.status === 400 || response.status === 401 || response.status === 403) this.clear()
      return false
    }
    this.store((await response.json()) as TokenResponse)
    this.setSuspended(false)
    return true
  }

  /** True after the server said that access of the company is stopped. */
  onSuspended(listener: (suspended: boolean) => void): () => void {
    this.suspendedListeners.add(listener)
    listener(this.suspended)
    return () => this.suspendedListeners.delete(listener)
  }

  /** Ask the server again whether the company may work (the "try again" button). */
  async retrySuspended(): Promise<void> {
    await this.refresh()
  }

  private setSuspended(value: boolean) {
    if (this.suspended === value) return
    this.suspended = value
    this.suspendedListeners.forEach((listener) => listener(value))
  }

  private store(tokens: TokenResponse) {
    this.accessToken = tokens.accessToken
    this.storage.setItem(RefreshKey, tokens.refreshToken)
    try {
      this.channel?.postMessage({ type: 'refresh', token: tokens.refreshToken })
    } catch {
      // the other tabs then read the token they have; the server's replay window covers a short gap
    }
  }

  private clear(tell = true) {
    const wasSignedIn = this.accessToken !== null || this.storage.getItem(RefreshKey) !== null
    this.accessToken = null
    this.setSuspended(false)
    this.storage.removeItem(RefreshKey)
    this.storage.removeItem(AccountKey)
    if (wasSignedIn && tell) {
      try {
        this.channel?.postMessage({ type: 'signout' })
      } catch {
        // nothing to tell
      }
    }
    if (wasSignedIn) this.listeners.forEach((listener) => listener())
  }
}
