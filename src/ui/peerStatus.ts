const ONLINE_THRESHOLD_MS = 5 * 60 * 1_000

export function isPeerOnline(lastActive?: string, now = Date.now()): boolean {
  if (!lastActive) return false

  const timestamp = Date.parse(lastActive)
  if (!Number.isFinite(timestamp)) return false

  return now - timestamp <= ONLINE_THRESHOLD_MS
}
