import { describe, expect, it } from 'vitest'
import { networkIDFromURL, networkURL } from './networkURL'

describe('networkURL', () => {
  it('updates the selected network and preserves other URL state', () => {
    expect(networkURL('https://dashboard.example/?cli_request=abc&network=old#peers', 'support')).toBe('/network/support?cli_request=abc#peers')
  })

  it('removes the network parameter when no network is selected', () => {
    expect(networkURL('https://dashboard.example/?network=old&cli_request=abc', '')).toBe('/?cli_request=abc')
  })

  it('reads the selected network from its route and migrates legacy query URLs', () => {
    expect(networkIDFromURL('https://dashboard.example/network/home-test?cli_request=abc')).toBe('home-test')
    expect(networkIDFromURL('https://dashboard.example/?network=legacy')).toBe('legacy')
  })
})
