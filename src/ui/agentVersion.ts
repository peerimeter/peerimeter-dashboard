type ParsedVersion = {
  major: number
  minor: number
  patch: number
  prerelease: (number | string)[]
}

const VERSION_PATTERN = /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/

function parseVersion(value: string): ParsedVersion | null {
  const match = VERSION_PATTERN.exec(value)
  if (!match) return null
  const [, major, minor, patch, prerelease] = match
  const identifiers = prerelease ? prerelease.split('.') : []
  if (identifiers.some((identifier) => /^\d+$/.test(identifier) && identifier.length > 1 && identifier.startsWith('0'))) return null
  return {
    major: Number(major),
    minor: Number(minor),
    patch: Number(patch),
    prerelease: identifiers.map((identifier) => /^\d+$/.test(identifier) ? Number(identifier) : identifier),
  }
}

function comparePrerelease(left: (number | string)[], right: (number | string)[]): number {
  if (left.length === 0 || right.length === 0) {
    if (left.length === right.length) return 0
    return left.length === 0 ? 1 : -1
  }
  for (let index = 0; index < Math.min(left.length, right.length); index++) {
    const a = left[index]
    const b = right[index]
    if (a === b) continue
    if (typeof a === 'number' && typeof b === 'number') return a < b ? -1 : 1
    if (typeof a === 'number') return -1
    if (typeof b === 'number') return 1
    return a < b ? -1 : 1
  }
  return Math.sign(left.length - right.length)
}

export function compareAgentVersions(left: string, right: string): number | null {
  const a = parseVersion(left)
  const b = parseVersion(right)
  if (!a || !b) return null
  for (const key of ['major', 'minor', 'patch'] as const) {
    if (a[key] !== b[key]) return a[key] < b[key] ? -1 : 1
  }
  return comparePrerelease(a.prerelease, b.prerelease)
}

export function isStableReleaseTag(value: string): boolean {
  const parsed = parseVersion(value)
  return parsed !== null && parsed.prerelease.length === 0
}
