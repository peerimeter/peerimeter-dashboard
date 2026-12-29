import { expect, test } from '@playwright/test'

const initialNetwork = { version: 1, id: 'office', name: 'Office mesh', cidr: '10.90.0.0/24' }
const supportNetwork = { version: 1, id: 'office-support', name: 'Office support', cidr: '10.91.0.0/24', kind: 'maintenance' as const, parent_network_id: 'office' }
const registeredPeer = {
  version: 1,
  node_id: 'workstation-1',
  name: 'Workstation',
  public_key: 'AQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=',
  tunnel_address: '10.90.0.1',
  listen_port: 51820,
  local_addresses: ['192.168.1.10/24'],
  public_endpoint: '198.51.100.20:51820',
  primary_interface: 'en0',
}

async function demoPause(page: import('@playwright/test').Page) {
  if (process.env.PEERIMETER_DEMO) await page.waitForTimeout(1800)
}

test('API-key login, network creation, peer editing, and platform join commands', async ({ page }, testInfo) => {
  let networks = [initialNetwork, supportNetwork]
  let savedPeer: Record<string, unknown> | null = null
  let sessionAuthenticated = false
  let peerConfigRequests = 0
  let auditRequests = 0
  let forcedCatalogRefreshes = 0
  await page.route('**/api/v1/**', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.pathname === '/api/v1/auth/config') {
      await route.fulfill({ json: { password_login_enabled: true, github_sso_enabled: false } })
      return
    }
    if (url.pathname === '/api/v1/auth/login' && request.method() === 'POST') {
      const { api_key: apiKey } = request.postDataJSON()
      sessionAuthenticated = apiKey === 'test-api-key'
      await route.fulfill(apiKey === 'test-api-key'
        ? { json: { username: 'superadmin', auth_method: 'api_key' } }
        : { status: 401, contentType: 'application/json', body: JSON.stringify({ error: 'unauthorized' }) })
      return
    }
    if (url.pathname === '/api/v1/auth/session') {
      await route.fulfill(sessionAuthenticated
        ? { json: { username: 'superadmin', auth_method: 'api_key' } }
        : { status: 401, contentType: 'application/json', body: JSON.stringify({ error: 'unauthorized' }) })
      return
    }
    if (!sessionAuthenticated) {
      await route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ error: 'unauthorized' }) })
      return
    }
    if (url.pathname === '/api/v1/agent-updates/releases' && request.method() === 'GET') {
      const forced = url.searchParams.get('refresh') === 'true'
      if (forced) forcedCatalogRefreshes++
      const fetchedAt = new Date().toISOString()
      const latestTag = forced ? 'v1.3.0' : 'v1.2.0'
      const releaseTags = forced ? ['v1.3.0', 'v1.2.0'] : ['v1.2.0']
      await route.fulfill({ json: {
        version: 1,
        latest_tag: latestTag,
        fetched_at: fetchedAt,
        stale: false,
        available: true,
        releases: releaseTags.map((tag) => ({
          tag,
          published_at: fetchedAt,
          assets: [{ os: 'linux', arch: 'amd64', name: 'peerimeter-agent-linux-x86_64', sha256: `sha256:${'a'.repeat(64)}` }],
        })),
      } })
      return
    }
    if (/^\/api\/v1\/networks\/[^/]+\/agent-updates$/.test(url.pathname) && request.method() === 'GET') {
      await route.fulfill({ json: { version: 1, jobs: [] } })
      return
    }
    if (url.pathname === '/api/v1/networks' && request.method() === 'GET') {
      await route.fulfill({ json: { version: 1, networks: Object.fromEntries(networks.map((network) => [network.id, network])) } })
      return
    }
    if (url.pathname === '/api/v1/networks' && request.method() === 'POST') {
      networks = [...networks, request.postDataJSON()]
      await route.fulfill({ status: 201 })
      return
    }
    if (url.pathname === '/api/v1/networks/office/peers') {
      await route.fulfill({ json: { version: 1, peers: { [registeredPeer.node_id]: registeredPeer } } })
      return
    }
    if (url.pathname === '/api/v1/networks/office/peer-health') {
      await route.fulfill({ json: { version: 1, server_time: new Date().toISOString(), reports: [] } })
      return
    }
    if (url.pathname === '/api/v1/networks/office/audit-events') {
      expect(url.searchParams.get('order')).toBe('desc')
      auditRequests++
      if (auditRequests === 1) {
        await route.fulfill({ json: { version: 1, events: [], next_before: 0, until: 200, more: false } })
      } else {
        await route.fulfill({ json: { version: 1, next_before: 1, until: 200, more: false, events: [
          { id: 2, kind: 'newest_event', origin: 'service', node_id: 'workstation-1', occurred_at: '2026-12-03T00:00:00Z', received_at: '2026-12-03T00:00:00Z' },
          { id: 1, kind: 'older_event', origin: 'service', node_id: 'workstation-1', occurred_at: '2026-12-02T00:00:00Z', received_at: '2026-12-02T00:00:00Z' },
        ] } })
      }
      return
    }
    if (url.pathname.endsWith('/peers')) {
      await route.fulfill({ json: { version: 1, peers: {} } })
      return
    }
    if (url.pathname === '/api/v1/networks/office/nodes/workstation-1/config' && request.method() === 'GET') {
      peerConfigRequests++
      if (savedPeer) await route.fulfill({ json: savedPeer })
      else if (process.env.PEERIMETER_DEMO) await route.fulfill({ json: { version: 1 } })
      else await route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: 'configuration not found' }) })
      return
    }
    if (url.pathname === '/api/v1/networks/office/nodes/workstation-1/config' && request.method() === 'PUT') {
      savedPeer = request.postDataJSON()
      await route.fulfill({ status: 204 })
      return
    }
    if (url.pathname === '/api/v1/join-bundle') {
      expect(url.searchParams.get('network_id')).toBe('office')
      await route.fulfill({ json: { token: 'test-join-bundle-token' } })
      return
    }
    await route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: 'not found' }) })
  })

  await page.goto('/')
  await expect(page.getByRole('heading', { name: /your networks/i })).toBeVisible()
  await page.getByRole('textbox', { name: 'Service URL' }).fill('http://127.0.0.1:5173')
  await page.getByLabel('API key').fill('test-api-key')
  await page.getByRole('button', { name: 'Connect to service' }).click()
  await expect(page.getByRole('heading', { name: 'Office mesh' })).toBeVisible()
  await demoPause(page)
  await expect(page.getByRole('row').filter({ hasText: 'Workstation' })).toBeVisible()
  expect(forcedCatalogRefreshes).toBe(0)
  await page.getByRole('button', { name: 'Refresh releases' }).click()
  await expect.poll(() => forcedCatalogRefreshes).toBe(1)
  await expect(page.locator('.update-release-select option[value="latest"]')).toHaveText('Latest — v1.3.0')
  await expect.poll(() => peerConfigRequests).toBe(0)
  await expect(page.getByRole('columnheader', { name: 'LAST SYNC' })).toBeVisible()
  await expect(page.getByRole('columnheader', { name: 'MAINTENANCE ADDRESS' })).toBeVisible()
  await page.setViewportSize({ width: 800, height: 900 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  await page.setViewportSize({ width: 1280, height: 900 })
  await expect(page.getByText('Registered peers')).toBeVisible()
  await page.getByRole('button', { name: 'Endpoint audit logs' }).click()
  await expect(page.getByRole('heading', { name: 'Endpoint audit logs' })).toBeVisible()
  await expect.poll(() => auditRequests).toBe(2)
  await expect(page.locator('.audit-event').nth(0)).toContainText('newest event')
  await expect(page.locator('.audit-event').nth(1)).toContainText('older event')
  await expect(page.getByRole('button', { name: 'Load older events' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Close endpoint audit' }).click()
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 900 })
    await expect(page.getByRole('columnheader', { name: 'LAST SYNC' })).toBeVisible()
    await expect(page.getByRole('columnheader', { name: 'TUNNEL ADDRESS' })).toBeVisible()
    await expect(page.getByRole('columnheader', { name: 'STATUS' })).toBeVisible()
    await expect(page.getByRole('columnheader', { name: 'ENDPOINT' })).toBeVisible()
    const peerTable = page.locator('.peer-table')
    expect(await peerTable.evaluate((table) => table.parentElement!.scrollWidth > table.parentElement!.clientWidth)).toBe(true)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
    const workstation = page.getByRole('row').filter({ hasText: 'Workstation' })
    const status = await workstation.locator('.peer-status').boundingBox()
    const actions = await workstation.locator('.peer-row-actions').boundingBox()
    expect(status).not.toBeNull()
    expect(actions).not.toBeNull()
    expect(status!.x + status!.width).toBeLessThanOrEqual(actions!.x)
  }
  await page.setViewportSize({ width: 1280, height: 900 })
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem('peerimeter.session'))).toContain('"authMode":"session"')
  expect(await page.evaluate(() => sessionStorage.getItem('peerimeter.session'))).not.toContain('test-api-key')
  await expect(page.getByText('superadmin')).toBeVisible()
  await expect(page.getByText('API key', { exact: true })).toBeVisible()
  expect(await page.evaluate(() => localStorage.getItem('peerimeter.serviceURLs'))).toContain('http://127.0.0.1:5173')
  await page.screenshot({ path: testInfo.outputPath('dashboard-network.png'), fullPage: true })

  await page.getByRole('button', { name: 'Create network' }).first().click()
  const longNetworkName = 'Laboratory Support Network For Mobile Operations'
  await page.getByLabel('Network name').fill(longNetworkName)
  await expect(page.getByLabel('Network ID')).toHaveValue('laboratory-support-network-for-mobile-operations')
  await page.getByLabel('Private IPv4 CIDR').fill('10.91.0.0/24')
  await page.getByRole('button', { name: 'Create network', exact: true }).last().click()
  await expect(page.getByRole('heading', { name: longNetworkName })).toBeVisible()
  const networkSelector = page.getByRole('combobox', { name: 'Select main network' })
  await expect(networkSelector).toHaveValue('laboratory-support-network-for-mobile-operations')
  await expect(page).toHaveURL(/\/network\/laboratory-support-network-for-mobile-operations/)
  await page.setViewportSize({ width: 390, height: 900 })
  const addPeerButton = page.getByRole('button', { name: 'Add a peer' }).first()
  await expect(addPeerButton).toBeVisible()
  const addPeerBounds = await addPeerButton.boundingBox()
  expect(addPeerBounds).not.toBeNull()
  expect(addPeerBounds!.x + addPeerBounds!.width).toBeLessThanOrEqual(390)
  await page.setViewportSize({ width: 1280, height: 900 })
  await demoPause(page)
  await expect(page.getByText(/not found/i)).toHaveCount(0)
  expect(networks.at(-1)).toMatchObject({ id: 'laboratory-support-network-for-mobile-operations', name: longNetworkName, cidr: '10.91.0.0/24', version: 1 })

  await networkSelector.selectOption('office')
  await expect(page).toHaveURL(/\/network\/office/)
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Office mesh' })).toBeVisible()
  const supportSelector = page.getByRole('combobox', { name: 'Select support network' })
  await expect(supportSelector.locator('option')).toHaveCount(2)
  await supportSelector.selectOption('office-support')
  await expect(page).toHaveURL(/\/network\/office-support/)
  await expect(page.getByRole('heading', { name: 'Office support' })).toBeVisible()
  await supportSelector.selectOption('')
  await expect(page).toHaveURL(/\/network\/office$/)
  await expect(page.getByRole('heading', { name: 'Office mesh' })).toBeVisible()
  const peerNameButton = page.getByRole('button', { name: 'Open details for Workstation' })
  const requestsBeforeRowOpen = peerConfigRequests
  await peerNameButton.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { name: 'Workstation' })).toBeVisible()
  expect(peerConfigRequests).toBe(requestsBeforeRowOpen + 1)
  await expect(page.getByText(/does not revoke the network join token/i)).toBeVisible()
  await demoPause(page)
  await expect(page.getByText('Primary interface')).toBeVisible()
  await expect(page.getByText(/en0.*192.168.1.10\/24/)).toBeVisible()
  await page.getByRole('button', { name: 'Close', exact: true }).first().click()
  const editPeerButton = page.getByRole('button', { name: 'Edit Workstation' })
  const requestsBeforeEdit = peerConfigRequests
  await editPeerButton.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { name: 'Workstation' })).toBeVisible()
  expect(peerConfigRequests).toBe(requestsBeforeEdit + 1)
  await page.getByLabel('Display name').fill('Design Mac')
  await page.getByLabel('Notes').fill('Studio workstation')
  await page.getByRole('button', { name: 'Save details' }).click()
  await expect(page.getByRole('row', { name: /Design Mac/ })).toBeVisible()
  await demoPause(page)
  expect(savedPeer).toMatchObject({ version: 1, name: 'Design Mac', notes: 'Studio workstation' })

  await page.getByRole('button', { name: 'Add a peer' }).click()
  await expect(page.getByText('Linux & macOS')).toBeVisible()
  await demoPause(page)
  await page.screenshot({ path: testInfo.outputPath('join-commands.png'), fullPage: true })
  await expect(page.getByText('Windows', { exact: true })).toBeVisible()
  await expect(page.locator('pre').nth(0)).toContainText('sudo peerimeter-agent join')
  await expect(page.locator('pre').nth(0)).not.toContainText('--network-id')
  await expect(page.locator('pre').nth(1)).toContainText('Read-Host')
  await expect(page.locator('pre').nth(1)).toContainText('peerimeter-agent.exe" join')
  await expect(page.locator('pre').nth(1)).not.toContainText('test-join-bundle-token')
  await expect(page.getByText(/only to this network/i)).toBeVisible()
  await expect(page.getByText('••••••••••••••••', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Show join token' }).click()
  const tokenValue = page.getByLabel('Join token value')
  await expect(tokenValue).toHaveText('test-join-bundle-token')
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await tokenValue.evaluate((element) => {
    const range = document.createRange()
    range.selectNodeContents(element)
    window.getSelection()?.removeAllRanges()
    window.getSelection()?.addRange(range)
  })
  await page.keyboard.press('ControlOrMeta+C')
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('test-join-bundle-token')
  await page.getByRole('button', { name: 'Hide join token' }).click()
  await expect(tokenValue).toHaveCount(0)
  await expect(page.getByText('••••••••••••••••', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Copy token' }).click()
  await expect(page.getByRole('button', { name: 'Copied' })).toBeVisible()
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('test-join-bundle-token')
})

test('invalid API key stays on the login screen and shows the service error', async ({ page }) => {
  await page.route('**/api/v1/auth/config', async (route) => {
    await route.fulfill({ json: { password_login_enabled: true, github_sso_enabled: false } })
  })
  await page.route('**/api/v1/auth/login', async (route) => {
    await route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ error: 'unauthorized' }) })
  })
  await page.goto('/')
  await page.getByRole('textbox', { name: 'Service URL' }).fill('http://127.0.0.1:5173')
  await page.getByLabel('API key').fill('wrong-key')
  await page.getByRole('button', { name: 'Connect to service' }).click()
  await expect(page.getByText('unauthorized')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Connect to service' })).toBeVisible()
})

test('auth discovery errors are shown and can be retried', async ({ page }) => {
  let allowRetry = false
  await page.route('**/api/v1/auth/config', async (route) => {
    const requestURL = new URL(route.request().url())
    if (requestURL.origin === 'http://127.0.0.1:5173') {
      await route.fulfill({ json: { password_login_enabled: true, github_sso_enabled: false } })
      return
    }
    if (!allowRetry) {
      await route.fulfill({ status: 503 })
      return
    }
    await route.fulfill({ json: { password_login_enabled: false, github_sso_enabled: true } })
  })

  await page.goto('/')
  await page.getByRole('textbox', { name: 'Service URL' }).fill('https://service.example.test')
  await expect(page.getByRole('alert')).toContainText('Could not load sign-in options')
  await expect(page.getByLabel('API key')).toHaveCount(0)
  allowRetry = true
  await page.getByRole('button', { name: 'Retry sign-in options' }).click()
  await expect(page.getByRole('button', { name: 'Continue with GitHub' })).toBeVisible()
  await expect(page.getByRole('textbox', { name: 'Service URL' })).toBeEnabled()
})

test('restored GitHub session displays the username and sign-in method', async ({ page }) => {
  await page.addInitScript(() => {
    sessionStorage.setItem('peerimeter.session', JSON.stringify({ url: location.origin, key: '', authMode: 'session' }))
  })
  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname
    if (path === '/api/v1/auth/session') {
      await route.fulfill({ json: { username: 'octocat', auth_method: 'github' } })
    } else if (path === '/api/v1/networks') {
      await route.fulfill({ json: { version: 1, networks: {} } })
    } else if (path === '/api/v1/version') {
      await route.fulfill({ json: { version: 'test' } })
    } else {
      await route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: 'not found' }) })
    }
  })

  await page.goto('/')

  await expect(page.getByText('octocat', { exact: true })).toBeVisible()
  await expect(page.getByText('GitHub SSO', { exact: true })).toBeVisible()
})

test('wireguard graph lets an operator inspect both directions of a selected pair', async ({ page }) => {
  await page.addInitScript(() => {
    sessionStorage.setItem('peerimeter.session', JSON.stringify({ url: location.origin, key: '', authMode: 'session' }))
  })
  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname
    const now = new Date().toISOString()
    if (path === '/api/v1/auth/session') {
      await route.fulfill({ json: { username: 'operator', auth_method: 'github' } })
    } else if (path === '/api/v1/networks') {
      await route.fulfill({ json: { version: 1, networks: { office: initialNetwork } } })
    } else if (path === '/api/v1/networks/office/peers') {
      const peers = ['a', 'b', 'c'].map(node_id => [node_id, { ...registeredPeer, node_id, name: node_id.toUpperCase() }])
      await route.fulfill({ json: { version: 1, peers: Object.fromEntries(peers) } })
    } else if (path === '/api/v1/networks/office/peer-health') {
      const reports = [
        { node_id: 'a', observed_at: now, received_at: now, paths: [{ peer_id: 'c', state: 'healthy', evidence: 'recent_handshake', last_verified_handshake: now }] },
        { node_id: 'c', observed_at: now, received_at: now, paths: [{ peer_id: 'a', state: 'degraded', evidence: 'unanswered_outbound_traffic' }] },
      ]
      await route.fulfill({ json: { version: 1, server_time: now, reports } })
    } else {
      await route.fulfill({ status: 404, json: { error: 'configuration not found' } })
    }
  })
  await page.goto('/')
  const graph = page.getByRole('region', { name: 'WireGuard peer links' })
  await graph.getByRole('button', { name: 'C', exact: true }).click()
  await expect(graph.getByLabel('Peer node')).toHaveValue('c')
  const directions = graph.locator('.health-directions')
  await expect(directions.getByText('A → C', { exact: true })).toBeVisible()
  await expect(directions.getByText('healthy', { exact: true })).toBeVisible()
  await expect(directions.getByText('C → A', { exact: true })).toBeVisible()
  await expect(directions.getByText('degraded', { exact: true })).toBeVisible()
  await graph.getByLabel('Reporting node').selectOption('b')
  await expect(directions.getByText('unknown', { exact: true })).toHaveCount(2)
})
