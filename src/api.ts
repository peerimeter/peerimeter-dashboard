export type Network = { version: number; id: string; name: string; cidr: string; kind?: 'mesh' | 'maintenance'; parent_network_id?: string }
export type PeerIPv6Status = { primary_interface: boolean; global: boolean }
export type Peer = {
  version: number
  node_id: string
  name?: string
  public_key: string
  last_active?: string
  tunnel_address?: string
  listen_port?: number
  local_addresses?: string[]
  primary_interface?: string
  public_endpoint?: string
  agent_cli_version?: string
  os?: string
  arch?: string
  wireguard_engine?: string
  wireguard_backend?: string
  interface_name?: string
  stun_socket?: string
  termux_app_version?: string
  mtu?: number
  keepalive?: number
  ipv6?: PeerIPv6Status
  hosts_file_managed?: boolean
  managed?: boolean
  agent_update_supported?: boolean
  auth_type?: 'enrollment_token' | 'cli_credential'
  maintenance_public_key?: string
  maintenance_interface_name?: string
  maintenance_tunnel_address?: string
  maintenance_bastion?: boolean
  maintenance_active?: boolean
  maintenance_desired_state?: 'running' | 'stopped'
}
export type AgentReleaseAsset = { os: string; arch: string; name: string; sha256: string }
export type AgentRelease = { tag: string; published_at: string; assets: AgentReleaseAsset[] }
export type AgentReleaseCatalog = { version: 1; latest_tag: string; fetched_at?: string; stale: boolean; available: boolean; releases: AgentRelease[]; error?: string }
export type AgentUpdateProtectionMode = 'none' | 'maintenance_tunnel' | 'maintenance_ssh'
export type AgentUpdateState =
  | 'queued'
  | 'waiting_for_agent'
  | 'maintenance_starting'
  | 'awaiting_maintenance_handshake'
  | 'awaiting_maintenance_ssh'
  | 'downloading'
  | 'verifying'
  | 'installing'
  | 'restarting'
  | 'awaiting_main_handshake'
  | 'awaiting_main_ssh'
  | 'maintenance_retained'
  | 'released'
  | 'succeeded'
  | 'failed'
  | 'expired'
  | 'rolled_back'
  | 'recovered'
export type AgentUpdateJob = {
  id: string
  version: 1
  network_id: string
  node_id: string
  release_tag: string
  os: string
  arch: string
  artifact_sha256: string
  requested_by: string
  state: AgentUpdateState
  protection_mode?: AgentUpdateProtectionMode
  retain_maintenance_on_success?: boolean
  bastion_node_id?: string
  queued_at: string
  updated_at: string
  expires_at: string
  claimed_at?: string
  maintenance_last_handshake_at?: string
  main_last_handshake_at?: string
  safe_error?: string
  result_version?: string
}
export type ServiceVersion = { version: string }
export type PathHealth = {
  peer_id: string
  state: 'healthy' | 'degraded' | 'unknown'
  evidence: string
  last_verified_handshake?: string
}
export type PeerHealthReport = {
  node_id: string
  observed_at: string
  received_at: string
  paths: PathHealth[]
}
export type PeerHealthSnapshot = { version: 1; server_time: string; reports: PeerHealthReport[] }
export type EndpointAuditEvent = {
  id: number; kind: string; origin: string; node_id: string; peer_node_id?: string
  occurred_at: string; received_at: string; result?: string; state?: string
  previous_state?: string; evidence?: string; endpoint?: string; old_endpoint?: string
  source?: string; handshake_at?: string
}
export type EndpointAuditPage = { version: number; events: EndpointAuditEvent[]; next_after: number; next_before?: number; until: number; more: boolean }
export type EndpointAuditOptions = { after?: number; before?: number; until?: number; order?: 'asc' | 'desc'; signal?: AbortSignal }
export type AuthSession = { username: string; auth_method: 'api_key' | 'github'; expires_at?: number }
export type PeerConfig = { version: number; name?: string; notes?: string; mtu?: number; keepalive?: number; [key: string]: unknown }
export type NodeSettingsPatch = { tunnel_address?: string; mtu?: number; keepalive?: number; maintenance_bastion?: boolean }
export type CLIAuthorization = {
  request_id: string
  status: string
  device_name?: string
  auth_mode?: 'browser' | 'qr_code'
  networks: Network[]
}
export type CLIAuthorizationApproval = {
  callback_url?: string
  auth_mode?: 'browser' | 'qr_code'
  code?: string
  expires_at?: string
}
export type CLIAuthorizationDenial = {
  callback_url?: string
  auth_mode?: 'browser' | 'qr_code'
  status?: string
}
export type CLICredential = {
  id: string
  name: string
  username: string
  created_at: string
  last_used_at?: string
  revoked_at?: string
  network_ids: string[]
}

const MAX_SAVED_SERVICE_URLS = 20
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1'])

export function defaultServiceURL(configured: string | undefined, origin: string): string {
  return configured?.trim() || origin
}

const serviceURLsKey = 'peerimeter.serviceURLs'

export function normalizeServiceURL(url: string): string {
  return url.trim().replace(/\/+$/, '')
}

export function isValidServiceURL(url: string, allowInsecureHTTP = import.meta.env.VITE_ALLOW_INSECURE_HTTP === 'true'): boolean {
  const normalized = normalizeServiceURL(url)
  if (!normalized) return false
  let target: URL
  try {
    target = new URL(normalized)
  } catch {
    return false
  }
  if (target.username !== '' || target.password !== '') return false
  if (target.search !== '' || target.hash !== '') return false
  if (target.protocol !== 'https:' && !(target.protocol === 'http:' && (LOOPBACK_HOSTS.has(target.hostname) || allowInsecureHTTP))) {
    return false
  }
  const hostname = target.hostname
  if (!hostname) return false
  if (LOOPBACK_HOSTS.has(hostname)) return true
  if (hostname.startsWith('[') && hostname.endsWith(']')) return true
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(hostname)) {
    return hostname.split('.').every((octet) => Number(octet) >= 0 && Number(octet) <= 255)
  }
  const labels = hostname.split('.')
  return labels.length >= 1 && labels.every((label) => /^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?$/.test(label))
}

export function readStoredServiceURLs(storage: Pick<Storage, 'getItem'>): string[] {
  try {
    const stored: unknown = JSON.parse(storage.getItem(serviceURLsKey) ?? '[]')
    return Array.isArray(stored) ? stored.filter((value): value is string => typeof value === 'string') : []
  } catch {
    return []
  }
}

function browserStorage(): Storage | undefined {
  try {
    return localStorage
  } catch {
    return undefined
  }
}

export function savedServiceURLs(configured: string | undefined, origin: string, storage?: Pick<Storage, 'getItem'>): string[] {
  const defaultURL = normalizeServiceURL(defaultServiceURL(configured, origin))
  const target = storage ?? browserStorage()
  if (!target) return defaultURL ? [defaultURL] : []

  const urls = [...readStoredServiceURLs(target), defaultURL]
  return [...new Set(urls.map(normalizeServiceURL).filter(Boolean))]
}

export function rememberServiceURL(url: string, storage?: Pick<Storage, 'getItem' | 'setItem'>): string[] {
  const normalized = normalizeServiceURL(url)
  const target = storage ?? browserStorage()
  if (!target) return normalized ? [normalized] : []
  const urls = [...new Set([normalized, ...readStoredServiceURLs(target)].filter(Boolean))].slice(0, MAX_SAVED_SERVICE_URLS)
  try { target.setItem(serviceURLsKey, JSON.stringify(urls)) } catch { /* Keep the connected URL available in memory. */ }
  return urls
}

export class ServiceAPI {
  readonly baseURL: string
  readonly key: string
  readonly allowInsecureHTTP: boolean
  readonly authMode: 'bearer' | 'session'

  constructor(baseURL: string, key: string, authModeOrAllowInsecureHTTP: 'bearer' | 'session' | 'password' | 'github' | boolean = 'bearer', allowInsecureHTTP = import.meta.env.VITE_ALLOW_INSECURE_HTTP === 'true') {
    this.baseURL = normalizeServiceURL(baseURL)
    this.key = key
    this.authMode = typeof authModeOrAllowInsecureHTTP === 'boolean' || authModeOrAllowInsecureHTTP === 'password' ? 'bearer' : authModeOrAllowInsecureHTTP === 'github' ? 'session' : authModeOrAllowInsecureHTTP
    this.allowInsecureHTTP = typeof authModeOrAllowInsecureHTTP === 'boolean' ? authModeOrAllowInsecureHTTP : allowInsecureHTTP
  }

  private validateURL(): void {
    const target = new URL(this.baseURL)
    if (target.protocol !== 'https:' && !(target.protocol === 'http:' && (LOOPBACK_HOSTS.has(target.hostname) || this.allowInsecureHTTP))) {
      throw new Error('Service URL must use HTTPS unless it points to a loopback address')
    }
  }

  private async requestResponse(path: string, init: RequestInit = {}): Promise<Response> {
    this.validateURL()
    const response = await fetch(`${this.baseURL}${path}`, {
      ...init,
      credentials: this.authMode === 'session' ? 'include' : 'same-origin',
      headers: {
        ...(this.authMode === 'bearer' ? { Authorization: `Bearer ${this.key}` } : {}),
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        ...init.headers,
      },
    })
    if (!response.ok) {
      let message = `${response.status} ${response.statusText}`
      try {
        const body = await response.json() as { error?: string }
        if (body.error) message = body.error
      } catch { /* Keep the HTTP status when the service has no JSON error. */ }
      throw new Error(message)
    }
    return response
  }

  private async requestJSON<T>(path: string, init: RequestInit = {}): Promise<T> {
    const response = await this.requestResponse(path, init)
    return response.json() as Promise<T>
  }

  private async requestVoid(path: string, init: RequestInit = {}): Promise<void> {
    await this.requestResponse(path, init)
  }

  async verify(): Promise<Network[]> { return this.networks() }
  async exchangeAPIKey(key: string): Promise<AuthSession> {
    this.validateURL()
    const response = await fetch(`${this.baseURL}/api/v1/auth/login`, {
      method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ api_key: key }),
    })
    if (!response.ok) {
      let message = `${response.status} ${response.statusText}`
      try { const body = await response.json() as { error?: string }; if (body.error) message = body.error } catch { /* Keep HTTP status. */ }
      throw new Error(message)
    }
    return response.json() as Promise<AuthSession>
  }
  async session(): Promise<AuthSession> { return this.requestJSON<AuthSession>('/api/v1/auth/session') }
  async logout(): Promise<void> {
    if (this.authMode === 'session') await this.requestVoid('/api/v1/auth/logout', { method: 'POST' })
  }
  async version(): Promise<string> {
    const result = await this.requestJSON<ServiceVersion>('/api/v1/version')
    return result.version
  }
  async networks(): Promise<Network[]> {
    const result = await this.requestJSON<{ networks: Record<string, Network> }>('/api/v1/networks')
    return Object.values(result.networks ?? {}).sort((a, b) => a.name.localeCompare(b.name))
  }
  async createNetwork(network: Network): Promise<void> {
    await this.requestVoid('/api/v1/networks', { method: 'POST', body: JSON.stringify(network) })
  }
  async peers(networkID: string, signal?: AbortSignal): Promise<Peer[]> {
    const result = await this.requestJSON<{ peers: Record<string, Peer> }>(
      `/api/v1/networks/${encodeURIComponent(networkID)}/peers`,
      { signal },
    )
    return Object.values(result.peers ?? {}).sort((a, b) => a.node_id.localeCompare(b.node_id))
  }
  async agentReleaseCatalog(signal?: AbortSignal): Promise<AgentReleaseCatalog> {
    return this.loadAgentReleaseCatalog('/api/v1/agent-updates/releases', signal)
  }
  async refreshAgentReleaseCatalog(signal?: AbortSignal): Promise<AgentReleaseCatalog> {
    return this.loadAgentReleaseCatalog('/api/v1/agent-updates/releases?refresh=true', signal)
  }
  private async loadAgentReleaseCatalog(path: string, signal?: AbortSignal): Promise<AgentReleaseCatalog> {
    const result = await this.requestJSON<unknown>(path, { signal })
    if (!isRecord(result) || result.version !== 1 || typeof result.latest_tag !== 'string' || typeof result.stale !== 'boolean' || typeof result.available !== 'boolean' ||
      (result.fetched_at !== undefined && result.fetched_at !== '' && !isTimestamp(result.fetched_at)) ||
      (result.available && !isTimestamp(result.fetched_at)) || (result.error !== undefined && typeof result.error !== 'string') ||
      !Array.isArray(result.releases) || result.releases.length > 10 || !result.releases.every(isAgentRelease) ||
      (result.available && (!isStableAgentReleaseTag(result.latest_tag) || !result.releases.some((release) => release.tag === result.latest_tag)))) {
      throw new Error('Invalid agent release catalog response')
    }
    return {
      version: 1, latest_tag: result.latest_tag, fetched_at: result.fetched_at || undefined, stale: result.stale,
      available: result.available, releases: result.releases,
      ...(result.error ? { error: result.error } : {}),
    }
  }
  async agentUpdateJobs(networkID: string, signal?: AbortSignal): Promise<AgentUpdateJob[]> {
    const result = await this.requestJSON<unknown>(`/api/v1/networks/${encodeURIComponent(networkID)}/agent-updates`, { signal })
    if (!isRecord(result) || result.version !== 1 || !Array.isArray(result.jobs) || !result.jobs.every(isAgentUpdateJob)) {
      throw new Error('Invalid agent update jobs response')
    }
    return result.jobs
  }
  async createAgentUpdateJobs(networkID: string, releaseTag: string, nodeIDs: string[], protectionMode?: AgentUpdateProtectionMode, retainMaintenanceOnSuccess?: boolean): Promise<AgentUpdateJob[]> {
    const payload: { version: 1; release_tag: string; node_ids: string[]; protection_mode?: AgentUpdateProtectionMode; retain_maintenance_on_success?: boolean } = {
      version: 1, release_tag: releaseTag, node_ids: nodeIDs,
    }
    if (protectionMode) payload.protection_mode = protectionMode
    if (retainMaintenanceOnSuccess) payload.retain_maintenance_on_success = true
    const result = await this.requestJSON<unknown>(`/api/v1/networks/${encodeURIComponent(networkID)}/agent-updates`, {
      method: 'POST', body: JSON.stringify(payload),
    })
    if (!isRecord(result) || result.version !== 1 || !Array.isArray(result.jobs) || !result.jobs.every(isAgentUpdateJob)) {
      throw new Error('Invalid agent update jobs response')
    }
    return result.jobs
  }
  async startNodeMaintenance(networkID: string, nodeID: string): Promise<{ maintenance_desired_state: string }> {
    const result = await this.requestJSON<unknown>(`/api/v1/networks/${encodeURIComponent(networkID)}/nodes/${encodeURIComponent(nodeID)}/maintenance/start`, { method: 'POST' })
    if (!isRecord(result) || typeof result.maintenance_desired_state !== 'string') {
      throw new Error('Invalid maintenance start response')
    }
    return { maintenance_desired_state: result.maintenance_desired_state }
  }
  async stopNodeMaintenance(networkID: string, nodeID: string): Promise<{ maintenance_desired_state: string }> {
    const result = await this.requestJSON<unknown>(`/api/v1/networks/${encodeURIComponent(networkID)}/nodes/${encodeURIComponent(nodeID)}/maintenance/stop`, { method: 'POST' })
    if (!isRecord(result) || typeof result.maintenance_desired_state !== 'string') {
      throw new Error('Invalid maintenance stop response')
    }
    return { maintenance_desired_state: result.maintenance_desired_state }
  }
  async retryAgentUpdate(networkID: string, jobID: string): Promise<AgentUpdateJob> {
    const result = await this.requestJSON<unknown>(`/api/v1/networks/${encodeURIComponent(networkID)}/agent-updates/${encodeURIComponent(jobID)}/retry`, { method: 'POST' })
    if (!isAgentUpdateJob(result)) throw new Error('Invalid agent update job response')
    return result
  }
  async releaseMaintenanceTunnel(networkID: string, jobID: string): Promise<AgentUpdateJob> {
    const result = await this.requestJSON<unknown>(`/api/v1/networks/${encodeURIComponent(networkID)}/agent-updates/${encodeURIComponent(jobID)}/release-maintenance`, { method: 'POST' })
    if (!isAgentUpdateJob(result)) throw new Error('Invalid agent update job response')
    return result
  }
  async peerHealth(networkID: string, signal: AbortSignal): Promise<PeerHealthSnapshot> {
    const value = await this.requestJSON<unknown>(`/api/v1/networks/${encodeURIComponent(networkID)}/peer-health`, { signal })
    if (!isRecord(value) || value.version !== 1 || !isTimestamp(value.server_time) ||
      !Array.isArray(value.reports) || value.reports.length > 1024 || !value.reports.every(isPeerHealthReport)) {
      throw new Error('Invalid peer health response')
    }
    return { version: 1, server_time: value.server_time, reports: value.reports }
  }
  async endpointAudit(networkID: string, from: string, to: string, options: EndpointAuditOptions = {}): Promise<EndpointAuditPage> {
    const query = new URLSearchParams({ from, to })
    if (options.after) query.set('after', String(options.after))
    if (options.before) query.set('before', String(options.before))
    if (options.until) query.set('until', String(options.until))
    if (options.order) query.set('order', options.order)
    return this.requestJSON<EndpointAuditPage>(`/api/v1/networks/${encodeURIComponent(networkID)}/audit-events?${query}`, { signal: options.signal })
  }
  async peerConfig(networkID: string, peerID: string, signal?: AbortSignal): Promise<PeerConfig | null> {
    try {
      return await this.requestJSON(`/api/v1/networks/${encodeURIComponent(networkID)}/nodes/${encodeURIComponent(peerID)}/config`, { signal })
    } catch (error) {
      if (error instanceof Error && error.message === 'configuration not found') return null
      throw error
    }
  }
  async savePeerConfig(networkID: string, peerID: string, config: PeerConfig): Promise<void> {
    await this.requestVoid(`/api/v1/networks/${encodeURIComponent(networkID)}/nodes/${encodeURIComponent(peerID)}/config`, {
      method: 'PUT', body: JSON.stringify(config),
    })
  }
  async updateNodeSettings(networkID: string, peerID: string, settings: NodeSettingsPatch): Promise<NodeSettingsPatch> {
    return this.requestJSON<NodeSettingsPatch>(`/api/v1/networks/${encodeURIComponent(networkID)}/nodes/${encodeURIComponent(peerID)}`, {
      method: 'PATCH', body: JSON.stringify(settings),
    })
  }
  async deletePeer(networkID: string, peerID: string): Promise<void> {
    await this.requestVoid(`/api/v1/networks/${encodeURIComponent(networkID)}/nodes/${encodeURIComponent(peerID)}`, { method: 'DELETE' })
  }
  async joinToken(networkID: string): Promise<string> {
    const result = await this.requestJSON<{ token: string }>(`/api/v1/join-bundle?network_id=${encodeURIComponent(networkID)}`)
    return result.token
  }
  async cliAuthorization(requestID: string): Promise<CLIAuthorization> {
    return this.requestJSON<CLIAuthorization>(`/api/v1/cli/authorization/${encodeURIComponent(requestID)}`)
  }
  async approveCLIAuthorization(requestID: string, name: string, networkIDs: string[]): Promise<CLIAuthorizationApproval> {
    return this.requestJSON<CLIAuthorizationApproval>(`/api/v1/cli/authorization/${encodeURIComponent(requestID)}/approve`, {
      method: 'POST', body: JSON.stringify({ device_name: name, network_ids: networkIDs }),
    })
  }
  async denyCLIAuthorization(requestID: string): Promise<CLIAuthorizationDenial> {
    return this.requestJSON<CLIAuthorizationDenial>(`/api/v1/cli/authorization/${encodeURIComponent(requestID)}/deny`, { method: 'POST' })
  }
  async cliCredentials(): Promise<CLICredential[]> {
    const result = await this.requestJSON<{ credentials: CLICredential[] }>('/api/v1/cli/credentials')
    return result.credentials ?? []
  }
  async revokeCLICredential(id: string): Promise<void> {
    await this.requestVoid(`/api/v1/cli/credentials/${encodeURIComponent(id)}`, { method: 'DELETE' })
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isTimestamp(value: unknown): value is string {
  return typeof value === 'string' && Number.isFinite(Date.parse(value))
}

const agentUpdateStates: AgentUpdateState[] = [
  'queued',
  'waiting_for_agent',
  'maintenance_starting',
  'awaiting_maintenance_handshake',
  'awaiting_maintenance_ssh',
  'downloading',
  'verifying',
  'installing',
  'restarting',
  'awaiting_main_handshake',
  'awaiting_main_ssh',
  'maintenance_retained',
  'released',
  'succeeded',
  'failed',
  'expired',
  'rolled_back',
  'recovered',
]

function isStableAgentReleaseTag(value: unknown): value is string {
  return typeof value === 'string' && /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(value)
}

function isAgentRelease(value: unknown): value is AgentRelease {
  return isRecord(value) && typeof value.tag === 'string' && isTimestamp(value.published_at) &&
    Array.isArray(value.assets) && value.assets.every((asset) => isRecord(asset) && typeof asset.os === 'string' &&
      typeof asset.arch === 'string' && typeof asset.name === 'string' && typeof asset.sha256 === 'string' && /^sha256:[a-f0-9]{64}$/.test(asset.sha256))
}

function isAgentUpdateJob(value: unknown): value is AgentUpdateJob {
  return isRecord(value) && typeof value.id === 'string' && value.version === 1 && typeof value.network_id === 'string' &&
    typeof value.node_id === 'string' && typeof value.release_tag === 'string' && typeof value.os === 'string' && typeof value.arch === 'string' &&
    typeof value.artifact_sha256 === 'string' && /^sha256:[a-f0-9]{64}$/.test(value.artifact_sha256) && typeof value.requested_by === 'string' &&
    agentUpdateStates.includes(value.state as AgentUpdateState) && isTimestamp(value.queued_at) && isTimestamp(value.updated_at) && isTimestamp(value.expires_at) &&
    (value.claimed_at === undefined || isTimestamp(value.claimed_at)) &&
    (value.maintenance_last_handshake_at === undefined || isTimestamp(value.maintenance_last_handshake_at)) &&
    (value.main_last_handshake_at === undefined || isTimestamp(value.main_last_handshake_at)) &&
    (value.protection_mode === undefined || value.protection_mode === 'none' || value.protection_mode === 'maintenance_tunnel' || value.protection_mode === 'maintenance_ssh') &&
    (value.bastion_node_id === undefined || typeof value.bastion_node_id === 'string') &&
    (value.safe_error === undefined || typeof value.safe_error === 'string')
}

function isPeerHealthReport(value: unknown): value is PeerHealthReport {
  return isRecord(value) && typeof value.node_id === 'string' && isTimestamp(value.observed_at) &&
    isTimestamp(value.received_at) && Array.isArray(value.paths) && value.paths.length <= 1023 && value.paths.every(isPathHealth)
}

function isPathHealth(value: unknown): value is PathHealth {
  return isRecord(value) && typeof value.peer_id === 'string' && typeof value.evidence === 'string' &&
    (value.state === 'healthy' || value.state === 'degraded' || value.state === 'unknown') &&
    (value.last_verified_handshake === undefined || isTimestamp(value.last_verified_handshake))
}

export function joinCommands() {
  const unix = `curl -fsSL https://agent.peerimeter.app/install.sh | sudo sh\nbash -c 'read -rsp "Paste the join token: " PEERIMETER_JOIN_TOKEN </dev/tty\nprintf "\\n"\nprintf "%s" "$PEERIMETER_JOIN_TOKEN" | sudo peerimeter-agent join\nunset PEERIMETER_JOIN_TOKEN'`
  const powershell = `& {\n  irm https://agent.peerimeter.app/install.ps1 | iex\n  $secureToken = Read-Host 'Paste the join token' -AsSecureString\n  $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureToken)\n  try {\n    [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer) | & "$env:ProgramFiles\\Peerimeter\\peerimeter-agent.exe" join\n  }\n  finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer); Remove-Variable secureToken }\n}`
  return { unix, powershell }
}
