export function saveSession(key: string, value: unknown) {
  try {
    sessionStorage.setItem(key, JSON.stringify(value))
    return true
  } catch {
    return false
  }
}

export function clearSavedSession(key: string) {
  try {
    sessionStorage.removeItem(key)
    return true
  } catch {
    return false
  }
}

export type SessionRestoreCredentials = { url: string; key: string; authMode?: 'session' | 'password' | 'github' }

export function sessionRestoreStrategy(credentials: SessionRestoreCredentials): 'bearer' | 'session' | null {
  if (!credentials.url) return null
  if (credentials.key) return 'bearer'
  if (credentials.authMode === 'password') return null
  return 'session'
}

export function startGitHubSignIn(key: string, credentials: unknown, redirect: () => void) {
  if (!saveSession(key, credentials)) return false
  redirect()
  return true
}

export function resolveOAuthServiceURL(serviceURL: string, origin: string): string {
  const rawURL = serviceURL.trim() || '/'
  const isRootRelative = rawURL.startsWith('/') && !rawURL.startsWith('//')
  const service = isRootRelative ? new URL(rawURL, origin) : new URL(rawURL)
  if ((service.protocol !== 'http:' && service.protocol !== 'https:') || !service.hostname ||
    service.username || service.password || service.search || service.hash) {
    throw new Error('Service URL must be an absolute HTTP(S) URL or a root-relative URL')
  }
  return service.toString().replace(/\/+$/, '')
}

export function githubLoginURL(serviceURL: string, search: string, origin: string): string {
  const resolvedServiceURL = resolveOAuthServiceURL(serviceURL, origin)
  const service = new URL(resolvedServiceURL)
  service.pathname = `${service.pathname.replace(/\/+$/, '')}/auth/github/login`
  const loginURL = service
  const cliRequestID = new URLSearchParams(search).get('cli_request')
  if (cliRequestID) {
    const returnQuery = new URLSearchParams({ cli_request: cliRequestID })
    loginURL.searchParams.set('return_to', `/?${returnQuery.toString()}`)
  }
  return loginURL.toString()
}
