import { afterEach, describe, expect, it, vi } from 'vitest'
import { clearSavedSession, saveSession, startGitHubSignIn } from './sessionStorage'

afterEach(() => vi.unstubAllGlobals())

describe('session storage recovery', () => {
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
})
