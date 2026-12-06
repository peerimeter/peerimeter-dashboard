import { describe, expect, it } from 'vitest'
import type { AgentUpdateJob } from '../api'
import { mergeAgentUpdateJobs } from './agentUpdates'

function job(id: string, state: AgentUpdateJob['state'], updatedAt: string): AgentUpdateJob {
  return {
    id, version: 1, network_id: 'network-a', node_id: `node-${id}`, release_tag: 'v1.2.3',
    os: 'linux', arch: 'amd64', artifact_sha256: `sha256:${'a'.repeat(64)}`, requested_by: 'admin',
    state, queued_at: '2026-01-01T00:00:00Z', updated_at: updatedAt, expires_at: '2026-01-02T00:00:00Z',
  }
}

describe('mergeAgentUpdateJobs', () => {
  it('keeps a newer polled state when a stale retry response arrives', () => {
    const current = [job('same', 'succeeded', '2026-01-01T00:05:00Z')]
    const result = mergeAgentUpdateJobs(current, [job('same', 'queued', '2026-01-01T00:04:00Z')])

    expect(result).toEqual(current)
  })

  it('inserts new jobs and applies retry responses newer than the stored state', () => {
    const result = mergeAgentUpdateJobs(
      [job('same', 'failed', '2026-01-01T00:04:00Z')],
      [job('same', 'queued', '2026-01-01T00:05:00Z'), job('new', 'queued', '2026-01-01T00:05:00Z')],
    )

    expect(result.map(({ id, state }) => [id, state])).toEqual([['same', 'queued'], ['new', 'queued']])
  })
})
