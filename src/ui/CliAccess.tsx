import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, Check, Copy, Laptop, ShieldCheck, Trash2 } from 'lucide-react'
import type { CLICredential, CLIAuthorization } from '../api'
import { ServiceAPI } from '../api'
import { formatDateTime } from './datetime'

const MAX_CLI_AUTHORIZED_NETWORKS = 64

export function formatCLIQRCode(code: string): string {
  const digits = code.replace(/\D/g, '')
  if (digits.length === 8) return `${digits.slice(0, 4)} ${digits.slice(4)}`
  return code
}

export function CliConsentPage({ api, requestID }: { api: ServiceAPI; requestID: string }) {
  const [authorization, setAuthorization] = useState<CLIAuthorization | null>(null)
  const [name, setName] = useState('Peerimeter CLI')
  const [selectedNetworks, setSelectedNetworks] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [verificationCode, setVerificationCode] = useState('')
  const [copiedCode, setCopiedCode] = useState(false)
  const [denied, setDenied] = useState(false)

  useEffect(() => {
    let active = true
    api.cliAuthorization(requestID).then((result) => {
      if (!active) return
      setAuthorization(result)
      if (result.device_name) setName(result.device_name)
    }).catch((cause) => {
      if (active) setError(cause instanceof Error ? cause.message : 'Could not load CLI authorization')
    }).finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [api, requestID])

  async function finish(callbackURL: string) {
    if (!isSafeLoopbackCallback(callbackURL)) throw new Error('Service returned an invalid local callback URL')
    location.assign(callbackURL)
  }

  async function copyVerificationCode() {
    setError('')
    try {
      await navigator.clipboard.writeText(verificationCode)
      setCopiedCode(true)
      window.setTimeout(() => setCopiedCode(false), 2000)
    } catch {
      setError('Could not copy code to clipboard. Please type the 8 digits shown above.')
    }
  }

  async function approve(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!authorization || !canAuthorizeNetworks(selectedNetworks, authorization.networks.map((network) => network.id))) {
      setError('Select between 1 and 64 available networks.')
      return
    }
    setBusy(true)
    setError('')
    try {
      const result = await api.approveCLIAuthorization(requestID, name.trim(), selectedNetworks)
      if ((result.auth_mode === 'qr_code' || authorization.auth_mode === 'qr_code') && result.code) {
        setVerificationCode(result.code)
        setBusy(false)
        return
      }
      if (!result.callback_url) throw new Error('Service returned an invalid CLI authorization response')
      await finish(result.callback_url)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not approve CLI access')
      setBusy(false)
    }
  }

  async function deny() {
    setBusy(true)
    setError('')
    try {
      const result = await api.denyCLIAuthorization(requestID)
      if (result.auth_mode === 'qr_code' || result.status === 'denied') {
        setDenied(true)
        setBusy(false)
        return
      }
      if (!result.callback_url) throw new Error('Service returned an invalid CLI authorization response')
      await finish(result.callback_url)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not deny CLI access')
      setBusy(false)
    }
  }

  const isQRMode = authorization?.auth_mode === 'qr_code'

  return <main className="cli-access-page">
    <section className="cli-access-card">
      <div className="cli-access-icon"><ShieldCheck size={22} /></div>
      <span className="eyebrow">PEERIMETER CLI</span>
      <h1>{verificationCode ? 'Enter this code' : denied ? 'Authorization denied' : 'Authorize this device'}</h1>
      <p className="cli-access-copy">{verificationCode ? 'Type this 8-digit code into the Peerimeter agent terminal to finish enrollment.' : denied ? 'This device was not granted access. You can close this window.' : 'Choose the networks this CLI installation may manage. You can revoke its access later from the dashboard.'}</p>
      {verificationCode ? <div className="cli-access-form">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '12px', padding: '20px', borderRadius: '12px', border: '1px solid var(--border, #2a3441)', background: 'rgba(255,255,255,0.03)', fontSize: '2rem', fontWeight: 700, letterSpacing: '0.18em', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace' }} aria-label="8-digit verification code">
          <span>{formatCLIQRCode(verificationCode)}</span>
        </div>
        {error && <p className="cli-access-error" role="alert">{error}</p>}
        <div className="cli-access-actions">
          <button type="button" className="button secondary" onClick={() => void copyVerificationCode()}>
            {copiedCode ? <><Check size={15} /> Copied</> : <><Copy size={15} /> Copy code</>}
          </button>
        </div>
      </div> : denied ? null : loading ? <p className="cli-access-muted" role="status">Loading authorization…</p> : !authorization ? <p className="cli-access-error" role="alert">{error || 'Could not load CLI authorization.'}</p> : authorization.status !== 'pending' ? <p className="cli-access-error" role="alert">This authorization request is no longer available. Start `peerimeter-agent join` again.</p> : <form className="form-stack cli-access-form" onSubmit={(event) => void approve(event)}>
        <label>Device name<input value={name} onChange={(event) => setName(event.target.value)} maxLength={80} required autoFocus /></label>
        <fieldset className="cli-network-picker">
          <legend>Networks to authorize (up to 64)</legend>
          {authorization.networks.map((network) => <label className="cli-network-option" key={network.id}>
            <input type="checkbox" checked={selectedNetworks.includes(network.id)} disabled={!selectedNetworks.includes(network.id) && selectedNetworks.length >= MAX_CLI_AUTHORIZED_NETWORKS} onChange={() => setSelectedNetworks((current) => toggleCLIAuthorizedNetwork(current, network.id))} />
            <span><b>{network.name}</b><small>{network.id} · {network.cidr}</small></span>
          </label>)}
          {authorization.networks.length === 0 && <p className="cli-access-muted">No networks are available to authorize.</p>}
        </fieldset>
        {error && <p className="cli-access-error" role="alert">{error}</p>}
        <div className="cli-access-actions">
          <button type="button" className="button secondary" disabled={busy} onClick={() => void deny()}>Deny</button>
          <button className="button primary" disabled={busy || !name.trim() || !canAuthorizeNetworks(selectedNetworks, authorization.networks.map((network) => network.id))}>{busy ? (isQRMode ? 'Generating code…' : 'Sending response…') : 'Authorize CLI'}</button>
        </div>
      </form>}
      <p className="cli-access-foot">{isQRMode ? 'This one-time 8-digit code is bound to the agent session via PKCE and expires shortly. The CLI credential is never shown in this browser.' : 'Only a one-time authorization code is sent through the local callback. The CLI exchanges it for the credential, which is never shown in this browser.'}</p>
    </section>
  </main>
}

export function toggleCLIAuthorizedNetwork(selected: string[], networkID: string): string[] {
  if (selected.includes(networkID)) return selected.filter((id) => id !== networkID)
  if (selected.length >= MAX_CLI_AUTHORIZED_NETWORKS) return selected
  return [...selected, networkID]
}

export function canAuthorizeNetworks(selected: string[], available: string[]): boolean {
  if (selected.length === 0 || selected.length > MAX_CLI_AUTHORIZED_NETWORKS) return false
  const allowed = new Set(available)
  return selected.every((id) => allowed.has(id))
}

export function CLICredentialsManager({ api, networks, onBack, onRevoked }: { api: ServiceAPI; networks: { id: string; name: string }[]; onBack: () => void; onRevoked?: () => void }) {
  const [credentials, setCredentials] = useState<CLICredential[]>([])
  const [loading, setLoading] = useState(true)
  const [revoking, setRevoking] = useState('')
  const [error, setError] = useState('')
  const loadGeneration = useRef(0)
  const networkNames = new Map(networks.map((network) => [network.id, network.name]))
  const listState = cliCredentialListState(loading, credentials.length, error !== '')

  async function load() {
    const requestGeneration = ++loadGeneration.current
    setLoading(true)
    setError('')
    try {
      const nextCredentials = await api.cliCredentials()
      if (requestGeneration === loadGeneration.current) setCredentials(nextCredentials)
    } catch (cause) {
      if (requestGeneration === loadGeneration.current) setError(cause instanceof Error ? cause.message : 'Could not load CLI credentials')
    } finally {
      if (requestGeneration === loadGeneration.current) setLoading(false)
    }
  }

  useEffect(() => {
    void load()
    return () => { loadGeneration.current++ }
  }, [api])

  async function revoke(id: string) {
    loadGeneration.current++
    setLoading(false)
    setRevoking(id)
    setError('')
    try {
      await api.revokeCLICredential(id)
      setCredentials((current) => current.map((credential) => credential.id === id
        ? { ...credential, revoked_at: new Date().toISOString() }
        : credential))
      await load()
      onRevoked?.()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not revoke CLI credential')
    } finally { setRevoking('') }
  }

  return <section className="cli-credentials-panel">
    <div className="cli-credentials-heading">
      <div><span className="eyebrow">ACCESS MANAGEMENT</span><h2>CLI credentials</h2><p>Credentials identify individual agent installations. Revocation blocks future API access; existing tunnels and peer registrations need separate cleanup.</p></div>
      <div className="cli-credentials-actions"><button className="button secondary compact" onClick={onBack}><ArrowLeft size={13} /> Networks</button><button className="button secondary compact" onClick={() => void load()} disabled={loading}>Refresh</button></div>
    </div>
    {error && <p className="cli-access-error" role="alert">{error}</p>}
    {listState === 'loading' ? <p className="cli-access-muted" role="status">Loading credentials…</p> : listState === 'empty' ? <div className="cli-credentials-empty"><Laptop size={20} /><span>No CLI credentials have been authorized.</span></div> : listState === 'list' ? <div className="cli-credentials-list">
      {credentials.map((credential) => <article className="cli-credential-row" key={credential.id}>
        <div className="cli-credential-icon"><Laptop size={17} /></div>
        <div className="cli-credential-details">
          <strong>{credential.name || 'Peerimeter CLI'}</strong>
          <small>Owner: {credential.username || 'unknown'} · Created {formatDateTime(credential.created_at)}{credential.last_used_at ? ` · Last used ${formatDateTime(credential.last_used_at)}` : ''}</small>
          <span>{credential.network_ids.map((id) => networkNames.get(id) ?? id).join(', ') || 'No networks'}</span>
        </div>
        {credential.revoked_at ? <span className="cli-revoked-label">Revoked</span> : <button className="button danger compact" disabled={revoking !== ''} onClick={() => void revoke(credential.id)}><Trash2 size={13} />{revoking === credential.id ? 'Revoking…' : 'Revoke'}</button>}
      </article>)}
    </div> : null}
  </section>
}

export function cliCredentialListState(loading: boolean, credentialCount: number, hasError: boolean): 'loading' | 'error' | 'empty' | 'list' {
  if (loading) return 'loading'
  if (credentialCount > 0) return 'list'
  return hasError ? 'error' : 'empty'
}

export function isSafeLoopbackCallback(raw: string): boolean {
  try {
    const callback = new URL(raw)
    const host = callback.hostname.toLowerCase()
    const loopback = host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host === '::1'
    const keys = [...callback.searchParams.keys()]
    const knownParameters = keys.length === 2 && keys.every((key) => key === 'state' || key === 'code' || key === 'error')
    const uniqueParameters = new Set(keys).size === keys.length
    const hasCode = callback.searchParams.getAll('code').length === 1 && callback.searchParams.get('code') !== ''
    const hasError = callback.searchParams.getAll('error').length === 1 && callback.searchParams.get('error') !== ''
    const hasState = callback.searchParams.getAll('state').length === 1 && callback.searchParams.get('state') !== ''
    const port = Number(callback.port)
    return callback.protocol === 'http:' && loopback && Number.isInteger(port) && port > 0 && port <= 65535 && callback.pathname !== '/' && callback.username === '' && callback.password === '' && callback.hash === '' && knownParameters && uniqueParameters && hasState && (hasCode !== hasError)
  } catch { return false }
}
