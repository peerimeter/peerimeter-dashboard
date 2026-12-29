export function networkURL(currentURL: string, networkID: string): string {
  const url = new URL(currentURL)
  url.pathname = networkID ? `/network/${encodeURIComponent(networkID)}` : '/'
  url.searchParams.delete('network')
  return `${url.pathname}${url.search}${url.hash}`
}

export function networkIDFromURL(currentURL: string): string {
  const url = new URL(currentURL)
  const match = url.pathname.match(/^\/network\/([^/]+)\/?$/)
  if (match) {
    try { return decodeURIComponent(match[1]) }
    catch { return '' }
  }
  return url.searchParams.get('network') ?? ''
}
