import { describe, expect, it } from 'vitest'
import { currentPeerPaths } from './PeerHealthGraph'
import type { PeerHealthSnapshot } from '../api'

describe('peer graph health', () => {
  const serverTime = Date.UTC(2026, 10, 30, 12)
  const stamp = (delta: number) => new Date(serverTime + delta).toISOString()
  const snapshot: PeerHealthSnapshot = {
    version: 1,
    server_time: stamp(0),
    reports: [
      {
        node_id: 'a', observed_at: stamp(-5000), received_at: stamp(-4000),
        paths: [{ peer_id: 'b', state: 'healthy', evidence: 'recent_handshake', last_verified_handshake: stamp(-170_000) }],
      },
      {
        node_id: 'b', observed_at: stamp(-60_000), received_at: stamp(-59_000),
        paths: [{ peer_id: 'a', state: 'degraded', evidence: 'unanswered_outbound_traffic' }],
      },
    ],
  }

  it('keeps directions independent when only one agent has a fresh report', () => {
    const paths = currentPeerPaths({ snapshot, loadedAt: 500 }, 500)
    expect(paths.get('a')?.get('b')?.state).toBe('healthy')
    expect(paths.get('b')?.get('a')).toBeUndefined()
  })

  it('expires verification and then removes a stale report without a new response', () => {
    const view = { snapshot, loadedAt: 500 }
    expect(currentPeerPaths(view, 11_500).get('a')?.get('b')?.state).toBe('unknown')
    expect(currentPeerPaths(view, 56_000).get('a')).toBeUndefined()
  })
})
