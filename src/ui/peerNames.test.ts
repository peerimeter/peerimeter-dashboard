import { describe, expect, it, vi } from 'vitest'
import type { Peer } from '../api'
import { loadMissingPeerNames } from './peerNames'

const peer = (node_id: string): Peer => ({ version: 1, node_id, public_key: `${node_id}-key` })

describe('loadMissingPeerNames', () => {
  it('only loads names that are not already cached', async () => {
    const lookup = vi.fn(async (_networkID: string, peerID: string) => ({ version: 1, name: `Name ${peerID}` }))

    const result = await loadMissingPeerNames('mesh', [peer('saved'), peer('new')], { saved: 'Saved name' }, lookup)

    expect(lookup).toHaveBeenCalledTimes(1)
    expect(lookup).toHaveBeenCalledWith('mesh', 'new')
    expect(result).toEqual({ names: { new: 'Name new' }, failures: [] })
  })

  it('uses server-provided names and skips their config lookup', async () => {
    const lookup = vi.fn(async (_networkID: string, peerID: string) => ({ version: 1, name: `Name ${peerID}` }))

    const result = await loadMissingPeerNames('mesh', [
      { ...peer('server'), name: ' Server name ' },
      peer('saved'),
      peer('new'),
    ], { saved: 'Saved name' }, lookup)

    expect(lookup).toHaveBeenCalledTimes(1)
    expect(lookup).toHaveBeenCalledWith('mesh', 'new')
    expect(result).toEqual({ names: { server: 'Server name', new: 'Name new' }, failures: [] })
  })

  it('returns failed name lookups so callers can show an error', async () => {
    const lookup = vi.fn(async () => { throw new Error('unavailable') })

    const result = await loadMissingPeerNames('mesh', [peer('offline')], {}, lookup)

    expect(result).toEqual({ names: { offline: 'offline' }, failures: ['offline'] })
  })

  it('passes an abort signal to config lookups', async () => {
    const controller = new AbortController()
    const lookup = vi.fn(async (_networkID: string, peerID: string) => ({ version: 1, name: `Name ${peerID}` }))

    await loadMissingPeerNames('mesh', [peer('new')], {}, lookup, controller.signal)

    expect(lookup).toHaveBeenCalledWith('mesh', 'new', controller.signal)
  })
})
