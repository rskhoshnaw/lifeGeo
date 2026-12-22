import { ApiClient, LoginFailed, SessionExpired } from './client.ts'

const tokens = (n: number) => ({ accessToken: `access-${n}`, refreshToken: `refresh-${n}`, tokenType: 'Bearer', expiresAt: '', refreshExpiresAt: '' })
const json = (status: number, body?: unknown) => new Response(body === undefined ? null : JSON.stringify(body), { status })

function setup(handler: (url: string, init: RequestInit) => Response | Promise<Response>) {
  const calls: { url: string; init: RequestInit }[] = []
  const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(input), init: init ?? {} })
    return handler(String(input), init ?? {})
  }) as typeof fetch
  sessionStorage.clear()
  return { api: new ApiClient('https://api.test/', fetcher, sessionStorage), calls }
}

const auth = (init: RequestInit) => new Headers(init.headers).get('Authorization')

describe('ApiClient', () => {
  it('signs in and keeps only the refresh token in session storage', async () => {
    const { api, calls } = setup(() => json(200, tokens(1)))
    const account = await api.login('T1', 'a@b.c', 'secret')
    expect(account).toEqual({ tenantCode: 'T1', email: 'a@b.c' })
    expect(calls[0].url).toBe('https://api.test/auth/login')
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ tenantCode: 'T1', email: 'a@b.c', password: 'secret' })
    expect(sessionStorage.getItem('lifedrop.refresh')).toBe('refresh-1')
    expect(JSON.stringify({ ...sessionStorage })).not.toContain('access-1')
    expect(JSON.stringify({ ...sessionStorage })).not.toContain('secret')
    expect(api.account).toEqual(account)
  })

  it.each([
    [401, 'invalid_credentials'],
    [400, 'invalid_credentials'],
    [403, 'device_only'],
    [429, 'too_many_attempts'],
    [500, 'server'],
  ])('maps login status %i to %s', async (status, reason) => {
    const { api } = setup(() => json(status))
    await expect(api.login('T1', 'a@b.c', 'x')).rejects.toEqual(new LoginFailed(reason as never))
    expect(api.account).toBeNull()
  })

  it('tells a stopped company apart and keeps the sign-in until access is opened again (step 5.121)', async () => {
    let stopped = false
    const { api } = setup((url) => {
      if (url.endsWith('/auth/login')) return json(200, tokens(1))
      if (url.endsWith('/auth/refresh')) return stopped ? json(403, { code: 'COMPANY_SUSPENDED' }) : json(200, tokens(2))
      return stopped ? json(401) : json(200)
    })
    await api.login('T1', 'a@b.c', 'x')
    const seen: boolean[] = []
    api.onSuspended((value) => seen.push(value))
    stopped = true
    await expect(api.request('/me')).rejects.toBeInstanceOf(SessionExpired)
    expect(sessionStorage.getItem('lifedrop.refresh')).toBe('refresh-1')
    stopped = false
    await api.retrySuspended()
    expect(seen).toEqual([false, true, false])
    expect(sessionStorage.getItem('lifedrop.refresh')).toBe('refresh-2')

    const login = setup(() => json(403, { code: 'COMPANY_SUSPENDED' }))
    await expect(login.api.login('T1', 'a@b.c', 'x')).rejects.toMatchObject({ reason: 'suspended' })
  })

  it('reports a network failure on login', async () => {
    const { api } = setup(() => Promise.reject(new TypeError('offline')))
    await expect(api.login('T1', 'a@b.c', 'x')).rejects.toMatchObject({ reason: 'network' })
  })

  it('refreshes once on 401, rotates the refresh token and repeats the request', async () => {
    let n = 1
    const { api, calls } = setup((url, init) => {
      if (url.endsWith('/auth/login')) return json(200, tokens(1))
      if (url.endsWith('/auth/refresh')) return json(200, tokens(++n))
      return auth(init) === 'Bearer access-1' ? json(401) : json(200, { ok: true })
    })
    await api.login('T1', 'a@b.c', 'x')
    const [a, b] = await Promise.all([api.request('/teams'), api.request('/regions')])
    expect([a.status, b.status]).toEqual([200, 200])
    expect(calls.filter((c) => c.url.endsWith('/auth/refresh'))).toHaveLength(1)
    expect(JSON.parse(String(calls.find((c) => c.url.endsWith('/auth/refresh'))!.init.body))).toEqual({ refreshToken: 'refresh-1' })
    expect(sessionStorage.getItem('lifedrop.refresh')).toBe('refresh-2')
  })

  it('signs out when the refresh is refused', async () => {
    const { api } = setup((url) => (url.endsWith('/auth/login') ? json(200, tokens(1)) : json(401)))
    await api.login('T1', 'a@b.c', 'x')
    const signedOut = vi.fn()
    api.onSignedOut(signedOut)
    await expect(api.request('/teams')).rejects.toBeInstanceOf(SessionExpired)
    expect(signedOut).toHaveBeenCalledTimes(1)
    expect(api.account).toBeNull()
  })

  it('keeps the sign-in when the server is restarting or busy (502, 503, 429, 500)', async () => {
    for (const status of [502, 503, 429, 500]) {
      const { api } = setup((url) => (url.endsWith('/auth/login') ? json(200, tokens(1)) : url.endsWith('/auth/refresh') ? json(status) : json(401)))
      await api.login('T1', 'a@b.c', 'x')
      const signedOut = vi.fn()
      api.onSignedOut(signedOut)
      await expect(api.request('/teams')).rejects.toBeInstanceOf(SessionExpired)
      expect(signedOut).not.toHaveBeenCalled()
      expect(sessionStorage.getItem('lifedrop.refresh')).toBe('refresh-1')
    }
  })

  it('after a page reload uses the stored refresh token before the first request', async () => {
    const { api, calls } = setup((url) => (url.endsWith('/auth/refresh') ? json(200, tokens(2)) : json(200, {})))
    sessionStorage.setItem('lifedrop.refresh', 'refresh-1')
    sessionStorage.setItem('lifedrop.account', JSON.stringify({ tenantCode: 'T1', email: 'a@b.c' }))
    expect(api.account).toEqual({ tenantCode: 'T1', email: 'a@b.c' })
    await api.request('/teams')
    expect(calls.map((c) => c.url)).toEqual(['https://api.test/auth/refresh', 'https://api.test/teams'])
    expect(auth(calls[1].init)).toBe('Bearer access-2')
  })

  it('logs out on the server and clears the session', async () => {
    const { api, calls } = setup((url) => (url.endsWith('/auth/login') ? json(200, tokens(1)) : json(204)))
    await api.login('T1', 'a@b.c', 'x')
    await api.logout()
    expect(calls[1].url).toBe('https://api.test/auth/logout')
    expect(auth(calls[1].init)).toBe('Bearer access-1')
    expect(api.account).toBeNull()
    expect(sessionStorage.length).toBe(0)
  })
})

// Two tabs of the panel (a customer file opens in its own tab) share one sign-in: a new refresh token reaches the other tab, and signing out too.
describe('ApiClient in two tabs', () => {
  class FakeChannel {
    static all: FakeChannel[] = []
    onmessage: ((event: MessageEvent) => void) | null = null
    readonly name: string
    constructor(name: string) {
      this.name = name
      FakeChannel.all.push(this)
    }
    postMessage(data: unknown) {
      for (const other of FakeChannel.all) if (other !== this) other.onmessage?.({ data } as MessageEvent)
    }
  }

  it('passes a rotated refresh token and a sign-out to the other tab', async () => {
    const original = globalThis.BroadcastChannel
    globalThis.BroadcastChannel = FakeChannel as unknown as typeof BroadcastChannel
    try {
      const store = (): Storage => {
        const map = new Map<string, string>()
        return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void map.set(k, v), removeItem: (k) => void map.delete(k), clear: () => map.clear(), key: () => null, length: 0 } as Storage
      }
      const [storeA, storeB] = [store(), store()]
      storeA.setItem('lifedrop.refresh', 'refresh-0')
      storeA.setItem('lifedrop.account', JSON.stringify({ tenantCode: 'T1', email: 'a@b.c' }))
      storeB.setItem('lifedrop.refresh', 'refresh-0')   // the copy the new tab got when it opened
      storeB.setItem('lifedrop.account', JSON.stringify({ tenantCode: 'T1', email: 'a@b.c' }))
      const fetcher = (async (input: RequestInfo | URL) => (String(input).endsWith('/auth/refresh') ? json(200, tokens(1)) : json(200, {}))) as typeof fetch
      const tabA = new ApiClient('https://api.test', fetcher, storeA)
      new ApiClient('https://api.test', fetcher, storeB)

      await tabA.request('/me')   // tab A has no access token yet, so it refreshes and rotates the token
      expect(storeA.getItem('lifedrop.refresh')).toBe('refresh-1')
      expect(storeB.getItem('lifedrop.refresh')).toBe('refresh-1')   // tab B now holds the same one, so it will not replay the old one

      await tabA.logout()
      expect(storeB.getItem('lifedrop.refresh')).toBeNull()
    } finally {
      globalThis.BroadcastChannel = original
      FakeChannel.all = []
    }
  })
})
