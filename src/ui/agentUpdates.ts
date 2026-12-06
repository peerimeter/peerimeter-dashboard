import type { AgentUpdateJob } from '../api'

export function mergeAgentUpdateJobs(current: AgentUpdateJob[], updates: AgentUpdateJob[]): AgentUpdateJob[] {
  const jobsByID = new Map(current.map((job) => [job.id, job]))
  for (const update of updates) {
    const existing = jobsByID.get(update.id)
    if (!existing || isAtLeastAsRecent(update.updated_at, existing.updated_at)) jobsByID.set(update.id, update)
  }
  return [...jobsByID.values()]
}

function isAtLeastAsRecent(candidate: string, existing: string): boolean {
  const candidateTime = Date.parse(candidate)
  const existingTime = Date.parse(existing)
  return Number.isFinite(candidateTime) && (!Number.isFinite(existingTime) || candidateTime >= existingTime)
}
