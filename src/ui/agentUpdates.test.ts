import { describe, expect, it } from 'vitest'
import type { AgentUpdateJob } from '../api'
import { isAgentUpdateTargetCountValid, isAgentUpdateTargetSatisfied, isMaintenanceProtectionReady, isRetryableCurrentJob, MAX_AGENT_UPDATE_TARGETS, mergeAgentUpdateJobs, planUpdateWaves, reconcileAgentUpdateJobs } from './agentUpdates'

function job(id: string, state: AgentUpdateJob['state'], updatedAt: string, nodeID = `node-${id}`): AgentUpdateJob {
  return {
    id, version: 1, network_id: 'network-a', node_id: nodeID, release_tag: 'v1.2.3',
    os: 'linux', arch: 'amd64', artifact_sha256: `sha256:${'a'.repeat(64)}`, requested_by: 'admin',
    state, queued_at: '2026-01-01T00:00:00Z', updated_at: updatedAt, expires_at: '2026-01-02T00:00:00Z',
  }
}

describe('mergeAgentUpdateJobs', () => {
  it('keeps a newer polled state when a stale retry response arrives', () => {
    const current = [job('same', 'succeeded', '2026-01-01T00:05:00Z')]
    const result = mergeAgentUpdateJobs(current, [job('same', 'queued', '2026-01-01T00:04:00Z')])

    expect(result[0].state).toBe('succeeded')
    expect(result[0].updated_at).toBe('2026-01-01T00:05:00Z')
  })

  it('inserts new jobs and applies retry responses newer than the stored state', () => {
    const result = mergeAgentUpdateJobs(
      [job('same', 'failed', '2026-01-01T00:04:00Z')],
      [job('same', 'queued', '2026-01-01T00:05:00Z'), job('new', 'queued', '2026-01-01T00:05:00Z')],
    )

    expect(result.map(({ id, state }) => [id, state])).toEqual([['same', 'queued'], ['new', 'queued']])
  })

  it('reconciles omitted jobs while preserving mutations completed after the poll began', () => {
    const obsolete = job('obsolete', 'waiting_for_agent', '2026-01-01T00:04:00Z')
    const createdDuringPoll = job('new', 'queued', '2026-01-01T00:05:00Z')

    expect(reconcileAgentUpdateJobs([obsolete, createdDuringPoll], [], new Set(['new']))).toEqual([createdDuringPoll])
  })

  it('only retries the latest failed or expired job for a peer', () => {
    const failed = job('old', 'failed', '2026-01-01T00:04:00Z', 'node-shared')
    const newerSucceeded = job('new', 'succeeded', '2026-01-01T00:05:00Z', 'node-shared')
    const latestByNode = new Map([[newerSucceeded.node_id, newerSucceeded]])
    const sameJobNowQueued = job('same', 'queued', '2026-01-01T00:05:00Z')

    expect(isRetryableCurrentJob(failed, latestByNode)).toBe(false)
    expect(isRetryableCurrentJob(newerSucceeded, latestByNode)).toBe(false)
    expect(isRetryableCurrentJob(job('same', 'failed', '2026-01-01T00:04:00Z'), new Map([[sameJobNowQueued.node_id, sameJobNowQueued]]))).toBe(false)
    expect(isRetryableCurrentJob(job('current', 'expired', '2026-01-01T00:04:00Z'), new Map([['node-current', job('current', 'expired', '2026-01-01T00:04:00Z')]]))).toBe(true)
  })

  it('uses a succeeded job to suppress a duplicate target while the peer version is stale', () => {
    const succeeded = job('success', 'succeeded', '2026-01-01T00:05:00Z')
    expect(isAgentUpdateTargetSatisfied(undefined, 'v1.2.3', succeeded, true)).toBe(true)
    expect(isAgentUpdateTargetSatisfied('v1.2.2', 'v1.2.3', succeeded, true)).toBe(true)
    expect(isAgentUpdateTargetSatisfied('v1.2.3', 'v1.2.3', undefined, false)).toBe(true)
    expect(isAgentUpdateTargetSatisfied('v1.2.2', 'v1.2.3', undefined, false)).toBe(false)
    expect(isAgentUpdateTargetSatisfied('v1.2.2', 'v1.2.3', job('failed', 'failed', '2026-01-01T00:05:00Z'), false)).toBe(false)
    expect(isAgentUpdateTargetSatisfied('v1.2.2', 'v1.2.3', succeeded, false)).toBe(false)
    expect(isAgentUpdateTargetSatisfied('v1.2.4', 'v1.2.3', succeeded, true)).toBe(true)
    expect(isAgentUpdateTargetSatisfied('dev', 'v1.2.3', succeeded, true)).toBe(false)
    expect(isAgentUpdateTargetSatisfied('dev', 'v1.2.3', succeeded, false)).toBe(false)
  })

  it('accepts at most 64 update targets', () => {
    expect(isAgentUpdateTargetCountValid(1)).toBe(true)
    expect(isAgentUpdateTargetCountValid(MAX_AGENT_UPDATE_TARGETS)).toBe(true)
    expect(isAgentUpdateTargetCountValid(MAX_AGENT_UPDATE_TARGETS + 1)).toBe(false)
    expect(isAgentUpdateTargetCountValid(0)).toBe(false)
  })

  it('detects maintenance protection readiness from desktop peers and bastion', () => {
    const peers = [
      { version: 1, node_id: 'bastion', public_key: 'k1', os: 'linux', maintenance_public_key: 'mk1', maintenance_bastion: true },
      { version: 1, node_id: 'worker', public_key: 'k2', os: 'linux', maintenance_public_key: 'mk2' },
      { version: 1, node_id: 'phone', public_key: 'k3', os: 'android' },
    ]
    expect(isMaintenanceProtectionReady(peers, ['worker'])).toBe(true)
    expect(isMaintenanceProtectionReady(peers, ['phone'])).toBe(false)
    expect(isMaintenanceProtectionReady(peers, ['bastion'])).toBe(false)
  })

  it('plans rolling bastion-first update waves before remaining peers', () => {
    const peers = [
      { version: 1, node_id: 'worker-1', public_key: 'k1' },
      { version: 1, node_id: 'bastion-b', public_key: 'k2', maintenance_bastion: true },
      { version: 1, node_id: 'worker-2', public_key: 'k3' },
      { version: 1, node_id: 'bastion-a', public_key: 'k4', maintenance_bastion: true },
    ]
    expect(planUpdateWaves(['worker-1', 'bastion-b', 'worker-2', 'bastion-a'], peers)).toEqual([
      ['bastion-a'],
      ['bastion-b'],
      ['worker-1', 'worker-2'],
    ])
    expect(planUpdateWaves(['worker-1', 'worker-2'], peers)).toEqual([['worker-1', 'worker-2']])
    expect(planUpdateWaves([], peers)).toEqual([])
  })
})
