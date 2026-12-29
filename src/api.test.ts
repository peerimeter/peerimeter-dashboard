import { afterEach, describe, expect, it, vi } from 'vitest'
import { defaultServiceURL, isValidServiceURL, joinCommands, normalizeServiceURL, readStoredServiceURLs, rememberServiceURL, savedServiceURLs, ServiceAPI } from './api'

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('isValidServiceURL', () => {
  it.each([
    'https://service.example.com',
    'https://service.example.com:8443/',
    'https://peerimeter',
    'http://localhost:8080',
    'http://127.0.0.1:8080',
    'http://[::1]:8080',
    'https://10.0.0.1:8443',
  ])('accepts valid service URL: %s', (url) => {
    expect(isValidServiceURL(url)).toBe(true)
  })

  it.each([
    '',
    '   ',
    'https://',
    'https://example.',
    'http://service.example.com',
    'ftp://service.example.com',
    'https://user:pass@service.example.com',
    'https://service.example.com?foo=bar',
    'https://service.example.com/#frag',
    'not a url',
  ])('rejects invalid or incomplete service URL: %s', (url) => {
    expect(isValidServiceURL(url, false)).toBe(false)
  })

  it('allows non-loopback HTTP only when explicitly enabled', () => {
    expect(isValidServiceURL('http://service.example.com:8080', true)).toBe(true)
    expect(isValidServiceURL('http://service.example.com:8080', false)).toBe(false)
  })
})

describe('ServiceAPI', () => {
  it('normalizes the service URL and sends the shared bearer key', async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify({ networks: {} }), { status: 200 }))
    vi.stubGlobal('fetch', fetcher)
    const api = new ServiceAPI('https://service.example.com///', 'secret-key')
    await api.networks()
    expect(fetcher).toHaveBeenCalledWith('https://service.example.com/api/v1/networks', expect.objectContaining({
      headers: { Authorization: 'Bearer secret-key' },
    }))
  })

  it('uses the HttpOnly cookie session for GitHub SSO without sending an API key', async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify({ networks: {} }), { status: 200 }))
    vi.stubGlobal('fetch', fetcher)
    await new ServiceAPI('https://service.example.com', '', 'github').networks()
    expect(fetcher).toHaveBeenCalledWith('https://service.example.com/api/v1/networks', expect.objectContaining({
      credentials: 'include', headers: {},
    }))
  })

  it('exchanges an API key for a cookie session without putting the key in headers', async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify({ username: 'superadmin', auth_method: 'api_key' }), { status: 200 }))
    vi.stubGlobal('fetch', fetcher)
    await new ServiceAPI('https://service.example.com', 'unused').exchangeAPIKey('secret-key')
    expect(fetcher).toHaveBeenCalledWith('https://service.example.com/api/v1/auth/login', expect.objectContaining({
      method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ api_key: 'secret-key' }),
    }))
  })

  it('reads the signed session identity using cookie credentials', async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify({ username: 'octocat', auth_method: 'github' }), { status: 200 }))
    vi.stubGlobal('fetch', fetcher)
    const session = await new ServiceAPI('https://service.example.com', '', 'session').session()
    expect(session.username).toBe('octocat')
    expect(fetcher).toHaveBeenCalledWith('https://service.example.com/api/v1/auth/session', expect.objectContaining({ credentials: 'include', headers: {} }))
  })

  it('revokes GitHub sessions and surfaces logout failures', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: 'untrusted origin' }), { status: 403 }))
    vi.stubGlobal('fetch', fetcher)
    const api = new ServiceAPI('https://service.example.com', '', 'github')
    await expect(api.logout()).resolves.toBeUndefined()
    await expect(api.logout()).rejects.toThrow('untrusted origin')
    expect(fetcher).toHaveBeenNthCalledWith(1, 'https://service.example.com/api/v1/auth/logout', expect.objectContaining({
      method: 'POST', credentials: 'include', headers: {},
    }))
  })

  it('sorts networks by display name', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ networks: {
      z: { version: 1, id: 'z', name: 'Zulu', cidr: '10.2.0.0/24' },
      a: { version: 1, id: 'a', name: 'Alpha', cidr: '10.1.0.0/24' },
    } }), { status: 200 })))
    const networks = await new ServiceAPI('https://service.example.com', 'key').networks()
    expect(networks.map((network) => network.name)).toEqual(['Alpha', 'Zulu'])
  })

  it('accepts empty successful responses for write operations', async () => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce(new Response(null, { status: 201 }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
    vi.stubGlobal('fetch', fetcher)
    const api = new ServiceAPI('https://service.example.com', 'key')

    await expect(api.createNetwork({ version: 1, id: 'mesh', name: 'Mesh', cidr: '10.0.0.0/24' })).resolves.toBeUndefined()
    await expect(api.savePeerConfig('mesh', 'node', { version: 1 })).resolves.toBeUndefined()
    await expect(api.deletePeer('mesh', 'node')).resolves.toBeUndefined()
    expect(fetcher.mock.calls[2][0]).toBe('https://service.example.com/api/v1/networks/mesh/nodes/node')
    expect(fetcher.mock.calls[2][1]).toEqual(expect.objectContaining({ method: 'DELETE' }))
  })

  it('surfaces structured service errors', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: 'network CIDR overlaps an existing network' }), { status: 409 })))
    await expect(new ServiceAPI('https://service.example.com', 'key').verify()).rejects.toThrow('network CIDR overlaps an existing network')
  })

  it('uses URL encoded network and peer identifiers', async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify({ peers: {} }), { status: 200 }))
    vi.stubGlobal('fetch', fetcher)
    const controller = new AbortController()
    await new ServiceAPI('https://service.example.com', 'key').peers('mesh one', controller.signal)
    expect(fetcher.mock.calls[0][0]).toBe('https://service.example.com/api/v1/networks/mesh%20one/peers')
    expect(fetcher.mock.calls[0][1].signal).toBe(controller.signal)
  })

  it('loads the service release catalog and creates version-pinned peer jobs', async () => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ version: 1, latest_tag: 'v1.2.0', fetched_at: '2026-12-01T00:00:00Z', stale: false, available: true, releases: [
        { tag: 'v1.2.0', published_at: '2026-12-01T00:00:00Z', assets: [{ os: 'linux', arch: 'amd64', name: 'agent', sha256: `sha256:${'a'.repeat(64)}` }] },
      ] }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ version: 1, jobs: [
        { id: 'opaque-job', version: 1, network_id: 'mesh id', node_id: 'node-1', release_tag: 'v1.2.0', os: 'linux', arch: 'amd64', artifact_sha256: `sha256:${'a'.repeat(64)}`, requested_by: 'admin', state: 'queued', queued_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z', expires_at: '2026-12-02T00:00:00Z' },
      ] }), { status: 202 }))
    vi.stubGlobal('fetch', fetcher)
    const api = new ServiceAPI('https://service.example.com', 'key')
    const catalog = await api.agentReleaseCatalog()
    expect(catalog.latest_tag).toBe('v1.2.0')
    const jobs = await api.createAgentUpdateJobs('mesh id', 'v1.2.0', ['node-1'])
    expect(jobs[0].release_tag).toBe('v1.2.0')
    expect(fetcher.mock.calls[0][0]).toBe('https://service.example.com/api/v1/agent-updates/releases')
    expect(fetcher.mock.calls[1][0]).toBe('https://service.example.com/api/v1/networks/mesh%20id/agent-updates')
    expect(fetcher.mock.calls[1][1]).toEqual(expect.objectContaining({
      method: 'POST', body: JSON.stringify({ version: 1, release_tag: 'v1.2.0', node_ids: ['node-1'] }),
    }))
  })

  it('forces a release catalog refresh through the explicit refresh API method', async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      version: 1, latest_tag: 'v1.3.0', fetched_at: '2026-12-01T00:00:00Z', stale: false, available: true, releases: [
        { tag: 'v1.3.0', published_at: '2026-12-01T00:00:00Z', assets: [{ os: 'linux', arch: 'amd64', name: 'agent', sha256: `sha256:${'a'.repeat(64)}` }] },
      ],
    }), { status: 200 }))
    vi.stubGlobal('fetch', fetcher)
    const api = new ServiceAPI('https://service.example.com', 'key')
    await api.refreshAgentReleaseCatalog()
    expect(fetcher).toHaveBeenCalledWith('https://service.example.com/api/v1/agent-updates/releases?refresh=true', expect.objectContaining({
      headers: { Authorization: 'Bearer key' },
    }))
  })

  it('rejects malformed agent update contracts', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ version: 1, latest_tag: 'latest', fetched_at: '2026-12-01T00:00:00Z', stale: false, available: true, releases: [] }), { status: 200 })))
    await expect(new ServiceAPI('https://service.example.com', 'key').agentReleaseCatalog()).rejects.toThrow('Invalid agent release catalog response')
  })

  it('accepts an unavailable catalog without making peers eligible', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ version: 1, latest_tag: '', stale: true, available: false, releases: [], error: 'GitHub release catalog is unavailable' }), { status: 200 })))
    const catalog = await new ServiceAPI('https://service.example.com', 'key').agentReleaseCatalog()
    expect(catalog.available).toBe(false)
    expect(catalog.error).toContain('unavailable')
  })

  it('retries one failed job using its opaque job ID', async () => {
    const job = {
      version: 1, id: 'opaque-job', network_id: 'mesh', node_id: 'node-1', release_tag: 'v1.2.0',
      os: 'linux', arch: 'amd64', artifact_sha256: `sha256:${'a'.repeat(64)}`, requested_by: 'admin',
      state: 'queued', queued_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z', expires_at: '2026-12-02T00:00:00Z',
    }
    const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify(job), { status: 202 }))
    vi.stubGlobal('fetch', fetcher)
    const retried = await new ServiceAPI('https://service.example.com', 'key').retryAgentUpdate('mesh', 'opaque-job')
    expect(retried.id).toBe('opaque-job')
    expect(fetcher).toHaveBeenCalledWith('https://service.example.com/api/v1/networks/mesh/agent-updates/opaque-job/retry', expect.objectContaining({ method: 'POST' }))
  })

  it('releases a retained maintenance tunnel and parses handshake telemetry', async () => {
    const job = {
      version: 1, id: 'opaque-job', network_id: 'mesh', node_id: 'node-1', release_tag: 'v1.2.0',
      os: 'linux', arch: 'amd64', artifact_sha256: `sha256:${'a'.repeat(64)}`, requested_by: 'admin',
      state: 'released', protection_mode: 'maintenance_tunnel', bastion_node_id: 'bastion',
      maintenance_last_handshake_at: '2026-12-01T00:01:00Z',
      queued_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:02:00Z', expires_at: '2026-12-02T00:00:00Z',
    }
    const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify(job), { status: 200 }))
    vi.stubGlobal('fetch', fetcher)
    const released = await new ServiceAPI('https://service.example.com', 'key').releaseMaintenanceTunnel('mesh', 'opaque-job')
    expect(released.state).toBe('released')
    expect(released.protection_mode).toBe('maintenance_tunnel')
    expect(released.maintenance_last_handshake_at).toBe('2026-12-01T00:01:00Z')
    expect(fetcher).toHaveBeenCalledWith('https://service.example.com/api/v1/networks/mesh/agent-updates/opaque-job/release-maintenance', expect.objectContaining({ method: 'POST' }))
  })

  it('starts and stops node maintenance and passes retain_maintenance_on_success', async () => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ maintenance_desired_state: 'running' }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ maintenance_desired_state: 'stopped' }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ version: 1, jobs: [] }), { status: 201 }))
    vi.stubGlobal('fetch', fetcher)
    const api = new ServiceAPI('https://service.example.com', 'key')
    expect((await api.startNodeMaintenance('mesh', 'node-1')).maintenance_desired_state).toBe('running')
    expect((await api.stopNodeMaintenance('mesh', 'node-1')).maintenance_desired_state).toBe('stopped')
    await api.createAgentUpdateJobs('mesh', 'v1.4.0', ['node-1'], 'maintenance_tunnel', true)
    expect(fetcher).toHaveBeenNthCalledWith(3, 'https://service.example.com/api/v1/networks/mesh/agent-updates', expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({ version: 1, release_tag: 'v1.4.0', node_ids: ['node-1'], protection_mode: 'maintenance_tunnel', retain_maintenance_on_success: true }),
    }))
  })

  it('requests endpoint audit events newest first with a before cursor', async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify({ version: 1, events: [], next_before: 40, until: 100, more: true }), { status: 200 }))
    vi.stubGlobal('fetch', fetcher)
    const api = new ServiceAPI('https://service.example.com', 'key')
    await api.endpointAudit('mesh one', '2026-01-01T00:00:00.000Z', '2026-01-08T00:00:00.000Z', {
      before: 40, until: 100, order: 'desc',
    })
    const [requestURL] = fetcher.mock.calls[0]
    const url = new URL(String(requestURL))
    expect(url.pathname).toBe('/api/v1/networks/mesh%20one/audit-events')
    expect(url.searchParams.get('order')).toBe('desc')
    expect(url.searchParams.get('before')).toBe('40')
    expect(url.searchParams.get('until')).toBe('100')
  })

  it('rejects remote HTTP service URLs before sending credentials', async () => {
    const fetcher = vi.fn()
    vi.stubGlobal('fetch', fetcher)
    await expect(new ServiceAPI('http://service.example.com', 'secret-key', false).verify()).rejects.toThrow('must use HTTPS')
    expect(fetcher).not.toHaveBeenCalled()
  })

  it('allows remote HTTP when explicitly enabled', async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify({ networks: {} }), { status: 200 }))
    vi.stubGlobal('fetch', fetcher)
    await new ServiceAPI('http://service.example.com', 'secret-key', true).verify()
    expect(fetcher).toHaveBeenCalledOnce()
  })

  it('reads the insecure HTTP override from the Vite environment', async () => {
    vi.stubEnv('VITE_ALLOW_INSECURE_HTTP', 'true')
    const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify({ networks: {} }), { status: 200 }))
    vi.stubGlobal('fetch', fetcher)
    await new ServiceAPI('http://service.example.com', 'secret-key').verify()
    expect(fetcher).toHaveBeenCalledOnce()
  })

  it.each(['http://localhost:8080', 'http://127.0.0.1:8080', 'http://[::1]:8080'])('allows HTTP loopback URL %s', async (url) => {
    const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify({ networks: {} }), { status: 200 }))
    vi.stubGlobal('fetch', fetcher)
    await new ServiceAPI(url, 'secret-key').verify()
    expect(fetcher).toHaveBeenCalledOnce()
  })

  it('requests a join bundle for the selected network', async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify({ token: 'bundle' }), { status: 200 }))
    vi.stubGlobal('fetch', fetcher)
    await new ServiceAPI('https://service.example.com', 'key').joinToken('mesh one')
    expect(fetcher.mock.calls[0][0]).toBe('https://service.example.com/api/v1/join-bundle?network_id=mesh%20one')
  })

  it('loads and approves a CLI authorization using the signed dashboard session', async () => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ request_id: 'request-1', status: 'pending', networks: [] }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ callback_url: 'http://127.0.0.1:41231/callback?code=once&state=state' }), { status: 200 }))
    vi.stubGlobal('fetch', fetcher)
    const api = new ServiceAPI('https://service.example.com', '', 'session')
    await expect(api.cliAuthorization('request-1')).resolves.toMatchObject({ status: 'pending' })
    await expect(api.approveCLIAuthorization('request-1', 'laptop', ['mesh-a'])).resolves.toMatchObject({
      callback_url: expect.stringContaining('127.0.0.1'),
    })
    expect(fetcher.mock.calls[0][1]).toEqual(expect.objectContaining({ credentials: 'include', headers: {} }))
    expect(fetcher.mock.calls[1][1]).toEqual(expect.objectContaining({
      method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ device_name: 'laptop', network_ids: ['mesh-a'] }),
    }))
  })

  it('lists CLI credential metadata and revokes a selected credential', async () => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ credentials: [{ id: 'cred-1', name: 'laptop', username: 'octocat', created_at: '2026-01-01T00:00:00Z', network_ids: ['mesh-a'] }] }), { status: 200 }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
    vi.stubGlobal('fetch', fetcher)
    const api = new ServiceAPI('https://service.example.com', '', 'session')
    await expect(api.cliCredentials()).resolves.toEqual([expect.objectContaining({ id: 'cred-1', username: 'octocat' })])
    await expect(api.revokeCLICredential('cred-1')).resolves.toBeUndefined()
    expect(fetcher.mock.calls[1][0]).toBe('https://service.example.com/api/v1/cli/credentials/cred-1')
    expect(fetcher.mock.calls[1][1]).toEqual(expect.objectContaining({ method: 'DELETE', credentials: 'include' }))
  })
})

describe('defaultServiceURL', () => {
  it('uses the configured default and falls back to the app origin', () => {
    expect(defaultServiceURL(' https://api.example.test/ ', 'https://dashboard.example.test')).toBe('https://api.example.test/')
    expect(defaultServiceURL(undefined, 'https://dashboard.example.test')).toBe('https://dashboard.example.test')
    expect(defaultServiceURL('  ', 'https://dashboard.example.test')).toBe('https://dashboard.example.test')
  })
})

describe('service URL storage helpers', () => {
  it('normalizes whitespace and trailing slashes', () => {
    expect(normalizeServiceURL('  https://service.example.test///  ')).toBe('https://service.example.test')
  })

  it('reads only string URLs and handles malformed or unavailable storage', () => {
    expect(readStoredServiceURLs({ getItem: () => '["https://one.test", 42, null]' })).toEqual(['https://one.test'])
    expect(readStoredServiceURLs({ getItem: () => '{bad json' })).toEqual([])
    expect(readStoredServiceURLs({ getItem: () => { throw new Error('storage unavailable') } })).toEqual([])
  })

  it('falls back to the normalized default URL when the localStorage getter throws', () => {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get: () => { throw new Error('storage unavailable') },
    })

    try {
      expect(savedServiceURLs(' https://default.example.test/// ', 'https://dashboard.example.test')).toEqual(['https://default.example.test'])
    } finally {
      if (descriptor) Object.defineProperty(globalThis, 'localStorage', descriptor)
      else Reflect.deleteProperty(globalThis, 'localStorage')
    }
  })
})

describe('savedServiceURLs', () => {
  it('retains the configured default and remembers only successful service URLs', () => {
    const data = new Map<string, string>()
    const storage = { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => data.set(key, value) }
    expect(savedServiceURLs(' https://default.example/ ', 'https://dashboard.example', storage)).toEqual(['https://default.example'])
    rememberServiceURL('https://connected.example/', storage)
    expect(savedServiceURLs('https://default.example', 'https://dashboard.example', storage)).toEqual(['https://connected.example', 'https://default.example'])
  })
})

describe('joinCommands', () => {
  it('pipes the network-scoped token from a hidden prompt on Unix and Windows', () => {
    const commands = joinCommands()
    expect(commands.unix).toContain('read -rsp "Paste the join token: "')
    expect(commands.unix).toContain('sudo peerimeter-agent join')
    expect(commands.unix).not.toContain('--network-id')
    expect(commands.powershell).toContain("Read-Host 'Paste the join token' -AsSecureString")
    expect(commands.powershell).toContain('Peerimeter\\peerimeter-agent.exe" join')
    expect(commands.powershell).not.toContain('--network-id')
  })
})

describe('ServiceAPI.updateNodeSettings', () => {
  it('sends PATCH to the node settings endpoint', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      expect(String(input)).toBe('https://service.example/api/v1/networks/net-1/nodes/node-1')
      expect(init?.method).toBe('PATCH')
      expect(JSON.parse(String(init?.body))).toEqual({ tunnel_address: '10.90.0.5', mtu: 1380, keepalive: 30 })
      return new Response(JSON.stringify({ tunnel_address: '10.90.0.5', mtu: 1380, keepalive: 30 }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    })
    const originalFetch = globalThis.fetch
    globalThis.fetch = fetchMock as typeof fetch
    try {
      const { ServiceAPI } = await import('./api')
      const client = new ServiceAPI('https://service.example', 'secret')
      const result = await client.updateNodeSettings('net-1', 'node-1', { tunnel_address: '10.90.0.5', mtu: 1380, keepalive: 30 })
      expect(result).toEqual({ tunnel_address: '10.90.0.5', mtu: 1380, keepalive: 30 })
      expect(fetchMock).toHaveBeenCalledTimes(1)
    } finally {
      globalThis.fetch = originalFetch
    }
  })
})
