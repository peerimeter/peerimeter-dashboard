import type { AgentUpdateJob } from '../api'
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
  return currentJob?.id === job.id && (currentJob.state === 'failed' || currentJob.state === 'expired')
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
