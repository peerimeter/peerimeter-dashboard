export function saveSession(key: string, value: unknown) {
  try {
    sessionStorage.setItem(key, JSON.stringify(value))
    return true
  } catch {
    return false
  }
}

export function clearSavedSession(key: string) {
  try {
    sessionStorage.removeItem(key)
    return true
  } catch {
    return false
  }
}

export function startGitHubSignIn(key: string, credentials: unknown, redirect: () => void) {
  if (!saveSession(key, credentials)) return false
  redirect()
  return true
}
