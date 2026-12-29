import { describe, expect, it } from 'vitest'
import { networkURL } from './networkURL'

describe('networkURL', () => {
  it('updates the selected network and preserves other URL state', () => {
    expect(networkURL('https://dashboard.example/?cli_request=abc&network=old#peers', 'support')).toBe('/?cli_request=abc&network=support#peers')
  })

  it('removes the network parameter when no network is selected', () => {
    expect(networkURL('https://dashboard.example/?network=old&cli_request=abc', '')).toBe('/?cli_request=abc')
  })
})
