import { describe, expect, it } from 'vitest'
import { isPeerOnline } from './peerStatus'

describe('isPeerOnline', () => {
  const now = Date.parse('2026-12-06T12:00:00Z')

  it('considers a sync within five minutes online', () => {
    expect(isPeerOnline('2026-12-06T11:55:01Z', now)).toBe(true)
  })

  it('considers a sync exactly five minutes old online', () => {
    expect(isPeerOnline('2026-12-06T11:55:00Z', now)).toBe(true)
  })

  it('considers an older sync offline', () => {
    expect(isPeerOnline('2026-12-06T11:54:59Z', now)).toBe(false)
  })

  it('considers missing or invalid sync times offline', () => {
    expect(isPeerOnline(undefined, now)).toBe(false)
    expect(isPeerOnline('not-a-date', now)).toBe(false)
  })
})
