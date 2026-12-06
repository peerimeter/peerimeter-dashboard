import { describe, expect, it } from 'vitest'
import { compareAgentVersions, isStableReleaseTag } from './agentVersion'

describe('compareAgentVersions', () => {
  it('orders stable versions by major, minor and patch', () => {
    expect(compareAgentVersions('v1.9.9', 'v1.10.0')).toBe(-1)
    expect(compareAgentVersions('v2.0.0', '1.99.99')).toBe(1)
    expect(compareAgentVersions('v3.4.5', '3.4.5')).toBe(0)
  })

  it('uses semantic prerelease ordering', () => {
    expect(compareAgentVersions('v1.0.0-alpha.2', 'v1.0.0-alpha.10')).toBe(-1)
    expect(compareAgentVersions('v1.0.0-rc.1', 'v1.0.0')).toBe(-1)
  })

  it('returns unknown for invalid or empty versions', () => {
    expect(compareAgentVersions('dev', 'v1.0.0')).toBeNull()
    expect(compareAgentVersions('', 'v1.0.0')).toBeNull()
    expect(compareAgentVersions('v01.0.0', 'v1.0.0')).toBeNull()
  })
})

describe('isStableReleaseTag', () => {
  it('accepts stable semver tags and rejects prereleases', () => {
    expect(isStableReleaseTag('v0.58.3')).toBe(true)
    expect(isStableReleaseTag('1.2.0')).toBe(true)
    expect(isStableReleaseTag('1.2.3+linux-amd64')).toBe(true)
    expect(isStableReleaseTag('v1.0.0-rc.1')).toBe(false)
    expect(isStableReleaseTag('latest')).toBe(false)
  })
})
