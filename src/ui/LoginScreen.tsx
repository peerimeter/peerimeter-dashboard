import { ArrowUpRight, Github, Globe2, KeyRound, LoaderCircle, Shield } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { isValidServiceURL, normalizeServiceURL } from '../api'
import { Brand } from './Sidebar'

type Credentials = { url: string; key: string; authMode?: 'password' | 'github' | 'session' }
type AuthConfig = { password_login_enabled: boolean; github_sso_enabled: boolean }
type AuthConfigState =
  | { url: string; status: 'loading' }
  | { url: string; status: 'ready'; config: AuthConfig }
  | { url: string; status: 'invalid' }
  | { url: string; status: 'error' }
const AUTH_CONFIG_TIMEOUT_MS = 10_000
const AUTH_CONFIG_DEBOUNCE_MS = 2_000

function isAuthConfig(value: unknown): value is AuthConfig {
  return typeof value === 'object' && value !== null &&
    'password_login_enabled' in value && typeof value.password_login_enabled === 'boolean' &&
    'github_sso_enabled' in value && typeof value.github_sso_enabled === 'boolean'
}

export function SessionRestoreScreen() {
  return <main className="login-page"><div className="loading-line"><span className="live-dot" />Loading…</div></main>
}

export function LoginScreen({ credentials, serviceURLs, error, busy, sessionStorageWarning, onCredentialsChange, onSubmit, onGitHubSignIn }: {
  credentials: Credentials
  serviceURLs: string[]
  error: string
  busy: boolean
  sessionStorageWarning: string
  onCredentialsChange: React.Dispatch<React.SetStateAction<Credentials>>
  onSubmit: React.FormEventHandler<HTMLFormElement>
  onGitHubSignIn: () => void
}) {
  const [authConfigState, setAuthConfigState] = useState<AuthConfigState | null>(null)
  const [retryCount, setRetryCount] = useState(0)
  const retryRequestedRef = useRef(false)
  const normalizedURL = normalizeServiceURL(credentials.url)
  const urlIsValid = isValidServiceURL(normalizedURL)
  const currentAuthState = authConfigState?.url === normalizedURL ? authConfigState : null
  const authConfig = currentAuthState?.status === 'ready' ? currentAuthState.config : null
  const selectedURL = serviceURLs.includes(normalizedURL) ? normalizedURL : '__custom'

  const handleSubmit: React.FormEventHandler<HTMLFormElement> = (event) => {
    if (!urlIsValid) {
      event.preventDefault()
      return
    }
    onSubmit(event)
  }

  useEffect(() => {
    const immediate = retryRequestedRef.current
    retryRequestedRef.current = false
    if (!normalizedURL) {
      setAuthConfigState(null)
      return
    }
    if (!urlIsValid) {
      setAuthConfigState(null)
      const invalidTimer = window.setTimeout(() => {
        setAuthConfigState({ url: normalizedURL, status: 'invalid' })
      }, AUTH_CONFIG_DEBOUNCE_MS)
      return () => window.clearTimeout(invalidTimer)
    }
    setAuthConfigState(null)
    let active = true
    const controller = new AbortController()
    let timeoutID: number | undefined
    const runFetch = () => {
      if (!active) return
      setAuthConfigState({ url: normalizedURL, status: 'loading' })
      timeoutID = window.setTimeout(() => controller.abort(), AUTH_CONFIG_TIMEOUT_MS)
      fetch(`${normalizedURL}/api/v1/auth/config`, { signal: controller.signal }).then(async (response) => {
        if (!response.ok) throw new Error('auth config unavailable')
        const config: unknown = await response.json()
        if (!isAuthConfig(config)) throw new Error('invalid auth config')
        return config
      }).then((config) => { if (active) setAuthConfigState({ url: normalizedURL, status: 'ready', config }) }).catch(() => {
        if (active) setAuthConfigState({ url: normalizedURL, status: 'error' })
      }).finally(() => {
        if (timeoutID !== undefined) window.clearTimeout(timeoutID)
      })
    }
    const debounceID = window.setTimeout(runFetch, immediate ? 0 : AUTH_CONFIG_DEBOUNCE_MS)
    return () => {
      active = false
      window.clearTimeout(debounceID)
      controller.abort()
      if (timeoutID !== undefined) window.clearTimeout(timeoutID)
    }
  }, [normalizedURL, urlIsValid, retryCount])

  return <main className="login-page">
    <div className="login-card">
      <Brand />
      <div className="login-copy">
        <span className="eyebrow">CONTROL PLANE</span>
        <h1>Your networks,<br /><em>in one place.</em></h1>
        <p>Connect to your Peerimeter Service and manage your mesh.</p>
      </div>
      {sessionStorageWarning && <p className="error-text" role="status">{sessionStorageWarning}</p>}
      <form onSubmit={handleSubmit} className="form-stack">
        {serviceURLs.length > 0 && <label>Previously used URL
          <select aria-label="Previous endpoint list" value={selectedURL} onChange={(event) => {
            onCredentialsChange({
              ...credentials,
              url: event.target.value === '__custom' ? '' : event.target.value,
            })
          }}>
            <option value="__custom">Enter a service URL</option>
            {serviceURLs.map((url) => <option key={url} value={url}>{url}</option>)}
          </select>
        </label>}
        <label>Service URL<span className="input-icon"><Globe2 size={16} />
          <input required type="text" inputMode="url" name="username" autoComplete="username" placeholder="https://service.example.com" value={credentials.url} onChange={(event) => onCredentialsChange({ ...credentials, url: event.target.value })} />
        </span></label>
        {authConfig?.password_login_enabled && <label>API key<span className="input-icon"><KeyRound size={16} />
          <input required type="password" name="password" autoComplete="current-password" placeholder="Paste your service API key" value={credentials.key} onChange={(event) => onCredentialsChange({ ...credentials, key: event.target.value })} />
        </span></label>}
        {currentAuthState?.status === 'loading' && <p className="loading-line" role="status"><LoaderCircle size={16} className="spin" />Checking sign-in options…</p>}
        {currentAuthState?.status === 'invalid' && <p className="error-text" role="alert">Enter a valid service URL. HTTPS is required unless it points to a loopback address.</p>}
        {currentAuthState?.status === 'error' && <div className="error-text" role="alert"><p>Could not load sign-in options. Check the service URL and try again. If the URL is correct, check that the service is reachable and allows this dashboard origin.</p><button className="button secondary" type="button" onClick={() => { retryRequestedRef.current = true; setRetryCount((count) => count + 1) }}>Retry sign-in options</button></div>}
        {error && <p className="error-text">{error}</p>}
        {authConfig?.password_login_enabled && <button className="button primary full" disabled={busy}>{busy ? <><LoaderCircle size={16} className="spin" />Connecting…</> : <>Connect to service<ArrowUpRight size={16} /></>}</button>}
        {authConfig?.github_sso_enabled && <button className="button primary full" type="button" disabled={busy || !normalizedURL || Boolean(sessionStorageWarning)} onClick={onGitHubSignIn}><Github size={16} />Continue with GitHub</button>}
      </form>
      {authConfig?.password_login_enabled && <p className="login-foot"><Shield size={14} /> Your API key stays in this browser tab session.</p>}
    </div>
    <div className="login-glow" />
  </main>
}
