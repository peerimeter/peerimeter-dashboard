export function readBooleanPreference(key: string): boolean {
  try {
    return localStorage.getItem(key) === 'true'
  } catch {
    return false
  }
}

export function writeBooleanPreference(key: string, value: boolean) {
  try {
    localStorage.setItem(key, String(value))
  } catch {
    // Keep the current preference in memory when browser storage is unavailable.
  }
}
