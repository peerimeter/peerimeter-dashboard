import type { Peer, PeerConfig } from '../api'

export type PeerNameLookup = (networkID: string, peerID: string, signal?: AbortSignal) => Promise<PeerConfig | null>

export async function loadMissingPeerNames(
  networkID: string,
  peers: Peer[],
  existingNames: Record<string, string>,
  lookup: PeerNameLookup,
  signal?: AbortSignal,
) {
  const serverNames = Object.fromEntries(peers.flatMap((peer) => {
    const name = peer.name?.trim()
    return name ? [[peer.node_id, name]] : []
  }))
  const missingPeers = peers.filter((peer) =>
    !Object.hasOwn(serverNames, peer.node_id) && !Object.hasOwn(existingNames, peer.node_id))
  const results = await Promise.all(missingPeers.map(async (peer) => {
    try {
      const config = signal
        ? await lookup(networkID, peer.node_id, signal)
        : await lookup(networkID, peer.node_id)
      return { nodeID: peer.node_id, name: String(config?.name || peer.node_id) }
    } catch (error) {
      return { nodeID: peer.node_id, name: peer.node_id, error }
    }
  }))

  return {
    names: { ...serverNames, ...Object.fromEntries(results.map(({ nodeID, name }) => [nodeID, name])) },
    failures: results.filter((result) => 'error' in result).map((result) => result.nodeID),
  }
}
