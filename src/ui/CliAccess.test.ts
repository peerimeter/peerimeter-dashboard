import { describe, expect, it } from 'vitest'
import { canAuthorizeNetworks, cliCredentialListState, formatCLIQRCode, isSafeLoopbackCallback, toggleCLIAuthorizedNetwork } from './CliAccess'

describe('CLI credential list state', () => {
  it('does not present an empty state when loading credentials fails', () => {
    expect(cliCredentialListState(false, 0, true)).toBe('error')
  })

  it('keeps already-loaded credentials visible when a refresh fails', () => {
    expect(cliCredentialListState(false, 2, true)).toBe('list')
  })

  it('shows an empty state only after a successful empty response', () => {
    expect(cliCredentialListState(false, 0, false)).toBe('empty')
  })
})

describe('CLI network authorization limit', () => {
  it('allows exactly 64 network selections and rejects a 65th addition', () => {
    const selected = Array.from({ length: 64 }, (_, index) => `network-${index}`)

    expect(canAuthorizeNetworks(selected, selected)).toBe(true)
    expect(toggleCLIAuthorizedNetwork(selected, 'network-64')).toEqual(selected)
    expect(canAuthorizeNetworks([...selected, 'network-64'], [...selected, 'network-64'])).toBe(false)
  })

  it('allows a selected network to be removed at the limit', () => {
    const selected = Array.from({ length: 64 }, (_, index) => `network-${index}`)

    expect(toggleCLIAuthorizedNetwork(selected, 'network-0')).toEqual(selected.slice(1))
    expect(canAuthorizeNetworks(['unknown'], selected)).toBe(false)
  })
  it('formats 8-digit QR codes in two groups of four', () => {
    expect(formatCLIQRCode('12345678')).toBe('1234 5678')
    expect(formatCLIQRCode('0012-3456')).toBe('0012 3456')
    expect(formatCLIQRCode('123')).toBe('123')
  })
})

describe('isSafeLoopbackCallback', () => {
  it.each([
    'http://127.0.0.1:41231/callback?code=one-time&state=random',
    'http://[::1]:41231/callback?error=access_denied&state=random',
    'http://localhost:41231/callback?code=one-time&state=random',
  ])('accepts a loopback authorization result: %s', (url) => {
    expect(isSafeLoopbackCallback(url)).toBe(true)
  })

  it.each([
    'https://127.0.0.1:41231/callback?code=one-time&state=random',
    'http://127.0.0.1.evil.test:41231/callback?code=one-time&state=random',
    'http://user@127.0.0.1:41231/callback?code=one-time&state=random',
    'http://127.0.0.1:41231/callback?credential=secret&state=random',
    'http://127.0.0.1:41231/callback?code=one-time',
    'http://127.0.0.1:41231/callback?code=one-time&error=denied&state=random',
    'http://127.0.0.1/callback?code=one-time&state=random',
    'http://127.0.0.1:41231/callback?code=one-time&state=random&state=other',
    'http://127.0.0.1:41231/callback?code=one-time&state=random&error_description=unexpected',
    'http://127.0.0.1:41231/callback?error=access_denied&error_description=unexpected&state=random',
  ])('rejects an unsafe or malformed callback: %s', (url) => {
    expect(isSafeLoopbackCallback(url)).toBe(false)
  })
})
