import { afterEach, describe, expect, it, vi } from 'vitest'
import { clearSavedSession, githubLoginURL, resolveOAuthServiceURL, saveSession, sessionRestoreStrategy, startGitHubSignIn } from './sessionStorage'

afterEach(() => vi.unstubAllGlobals())

describe('session storage recovery', () => {
  it('carries CLI consent back to the configured dashboard after service-hosted SSO', () => {
    const requestID = '0123456789012345678901234567890123456789012'
    const loginURL = new URL(githubLoginURL('https://api.peerimeter.example', `?cli_request=${requestID}`, 'https://dashboard.example'))

    expect(loginURL.origin).toBe('https://api.peerimeter.example')
    expect(loginURL.pathname).toBe('/auth/github/login')
    expect(loginURL.searchParams.get('return_to')).toBe(`/?cli_request=${requestID}`)
  })

  it('resolves an empty or root-relative service URL against the dashboard origin', () => {
    expect(resolveOAuthServiceURL('', 'https://dashboard.example')).toBe('https://dashboard.example')
    expect(resolveOAuthServiceURL('/service', 'https://dashboard.example')).toBe('https://dashboard.example/service')
    expect(githubLoginURL('/service', '?cli_request=request-id', 'https://dashboard.example'))
      .toBe('https://dashboard.example/service/auth/github/login?return_to=%2F%3Fcli_request%3Drequest-id')
  })

  it('rejects unsafe service URLs before constructing the GitHub login target', () => {
    expect(() => resolveOAuthServiceURL('javascript:alert(1)', 'https://dashboard.example')).toThrow('Service URL')
    expect(() => resolveOAuthServiceURL('https://service.example?token=secret', 'https://dashboard.example')).toThrow('Service URL')
  })

  it('keeps session actions usable when storage writes and removals are denied', () => {
    vi.stubGlobal('sessionStorage', {
      setItem: () => { throw new DOMException('Denied', 'SecurityError') },
      removeItem: () => { throw new DOMException('Denied', 'SecurityError') },
    })

    expect(saveSession('peerimeter.session', { url: 'https://service.example', authMode: 'session' })).toBe(false)
    expect(clearSavedSession('peerimeter.session')).toBe(false)
  })

  it('does not redirect to GitHub when session recovery state cannot be saved', () => {
    const redirect = vi.fn()
    vi.stubGlobal('sessionStorage', {
      setItem: () => { throw new DOMException('Denied', 'SecurityError') },
    })

    expect(startGitHubSignIn('peerimeter.session', { url: 'https://service.example', authMode: 'session' }, redirect)).toBe(false)
    expect(redirect).not.toHaveBeenCalled()
  })

  it('saves and clears session recovery data when storage is available', () => {
    const storage = new Map<string, string>()
    vi.stubGlobal('sessionStorage', {
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    })

    expect(saveSession('peerimeter.session', { url: 'https://service.example', authMode: 'session' })).toBe(true)
    expect(storage.get('peerimeter.session')).toBe('{"url":"https://service.example","authMode":"session"}')
    expect(clearSavedSession('peerimeter.session')).toBe(true)
    expect(storage.has('peerimeter.session')).toBe(false)
  })

  it('restores a shared cookie session in a new tab without copying credentials', () => {
    expect(sessionRestoreStrategy({ url: 'https://service.example', key: '' })).toBe('session')
  })

  it('keeps bearer credentials scoped to the current tab during session recovery', () => {
    expect(sessionRestoreStrategy({ url: 'https://service.example', key: 'tab-secret' })).toBe('bearer')
    expect(sessionRestoreStrategy({ url: '', key: '' })).toBeNull()
    expect(sessionRestoreStrategy({ url: 'https://service.example', key: '', authMode: 'password' })).toBeNull()
  })
})
