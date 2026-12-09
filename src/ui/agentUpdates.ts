import type { AgentUpdateJob, Peer } from '../api'
import { compareAgentVersions } from './agentVersion'

export const MAX_AGENT_UPDATE_TARGETS = 64

export function mergeAgentUpdateJobs(current: AgentUpdateJob[], updates: AgentUpdateJob[]): AgentUpdateJob[] {
  const jobsByID = new Map(current.map((job) => [job.id, job]))
  for (const update of updates) {
    const existing = jobsByID.get(update.id)
    if (!existing || isAtLeastAsRecent(update.updated_at, existing.updated_at)) jobsByID.set(update.id, update)
  }
  return [...jobsByID.values()]
}

export function reconcileAgentUpdateJobs(current: AgentUpdateJob[], snapshot: AgentUpdateJob[], preserveIDs: Set<string>): AgentUpdateJob[] {
  return mergeAgentUpdateJobs(snapshot, current.filter((job) => preserveIDs.has(job.id)))
}

export function isRetryableCurrentJob(job: AgentUpdateJob, latestByNode: Map<string, AgentUpdateJob>): boolean {
  const currentJob = latestByNode.get(job.node_id)
  return currentJob?.id === job.id && (currentJob.state === 'failed' || currentJob.state === 'expired' || currentJob.state === 'rolled_back' || currentJob.state === 'released')
}

export function isMaintenanceProtectionReady(peers: Peer[], targetNodeIDs: string[]): boolean {
  const targetSet = new Set(targetNodeIDs)
  const hasBastion = peers.some((peer) => Boolean(peer.maintenance_bastion) && Boolean(peer.maintenance_public_key) && !targetSet.has(peer.node_id))
  if (!hasBastion) return false
  return targetNodeIDs.every((id) => {
    const peer = peers.find((item) => item.node_id === id)
    const os = peer?.os?.trim().toLowerCase()
    return Boolean(peer && (os === 'linux' || os === 'darwin' || os === 'windows') && peer.maintenance_public_key)
  })
}

export function planUpdateWaves(targetNodeIDs: string[], peers: Peer[]): string[][] {
  if (targetNodeIDs.length === 0) return []
  const peerByID = new Map(peers.map((peer) => [peer.node_id, peer]))
  const bastions = targetNodeIDs.filter((id) => Boolean(peerByID.get(id)?.maintenance_bastion)).sort()
  const bastionSet = new Set(bastions)
  const workers = targetNodeIDs.filter((id) => !bastionSet.has(id))
  const waves: string[][] = bastions.map((id) => [id])
  if (workers.length > 0) waves.push(workers)
  return waves
}

export function isAgentUpdateTargetSatisfied(installedVersion: string | undefined, targetTag: string | undefined, latestJob: AgentUpdateJob | undefined, awaitingPeerRefresh: boolean): boolean {
  if (!targetTag) return false
  const installedComparison = installedVersion ? compareAgentVersions(installedVersion, targetTag) : null
  if (installedComparison === 0) return true
  return awaitingPeerRefresh && latestJob?.state === 'succeeded' && latestJob.release_tag === targetTag && (installedVersion === undefined || (installedComparison !== null && installedComparison !== 0))
}

export function isAgentUpdateTargetCountValid(count: number): boolean {
  return count > 0 && count <= MAX_AGENT_UPDATE_TARGETS
}

function isAtLeastAsRecent(candidate: string, existing: string): boolean {
  const candidateTime = Date.parse(candidate)
  const existingTime = Date.parse(existing)
  return Number.isFinite(candidateTime) && (!Number.isFinite(existingTime) || candidateTime >= existingTime)
}
