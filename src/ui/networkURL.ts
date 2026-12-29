export function networkURL(currentURL: string, networkID: string): string {
  const url = new URL(currentURL)
  if (networkID) url.searchParams.set('network', networkID)
  else url.searchParams.delete('network')
  return `${url.pathname}${url.search}${url.hash}`
}
