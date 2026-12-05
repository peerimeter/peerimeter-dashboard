import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { execFileSync } from 'node:child_process'

function dashboardCommit(): string {
  const pagesCommit = process.env.CF_PAGES_COMMIT_SHA
  if (pagesCommit && /^[0-9a-f]{7,40}$/i.test(pagesCommit)) {
    return pagesCommit.slice(0, 12)
  }

  try {
    return execFileSync('git', ['rev-parse', '--short=12', 'HEAD'], { encoding: 'utf8' }).trim()
  } catch {
    return 'unknown'
  }
}

function fetchDashboardTags(): { wasShallow: boolean; tagCount: number } {
  const isShallow = execFileSync('git', ['rev-parse', '--is-shallow-repository'], { encoding: 'utf8' }).trim() === 'true'
  const fetchArguments = isShallow
    ? ['fetch', '--unshallow', '--tags', '--force']
    : ['fetch', '--tags', '--force']

  execFileSync('git', [...fetchArguments, 'origin'], { stdio: ['ignore', 'ignore', 'inherit'] })

  const tags = execFileSync('git', ['tag', '--list', 'v[0-9]*'], { encoding: 'utf8' }).trim()
  const tagCount = tags ? tags.split(/\r?\n/).length : 0

  return { wasShallow: isShallow, tagCount }
}

function dashboardVersion(): string {
  const configured = process.env.DASHBOARD_VERSION?.trim() || process.env.VITE_DASHBOARD_VERSION?.trim()
  if (configured) {
    return configured
  }

  const isCloudflarePagesBuild = process.env.CF_PAGES !== undefined
    || process.env.CF_PAGES_BRANCH !== undefined
    || process.env.CF_PAGES_COMMIT_SHA !== undefined
  const isCI = process.env.CI === 'true'

  if (isCloudflarePagesBuild || isCI) {
    try {
      const { wasShallow, tagCount } = fetchDashboardTags()
      console.info('Dashboard version tag lookup:', {
        ci: process.env.CI ?? null,
        cfPages: process.env.CF_PAGES ?? null,
        branch: process.env.CF_PAGES_BRANCH ?? null,
        commit: process.env.CF_PAGES_COMMIT_SHA ?? null,
        shallowCheckout: wasShallow,
        releaseTagCount: tagCount,
      })
      if (tagCount === 0) {
        console.warn('No dashboard release tags are available after fetching from origin.')
        return 'dev'
      }
    } catch (error) {
      // Keep builds working when Pages cannot fetch repository tags.
      console.warn('Could not fetch dashboard version tags in Cloudflare Pages build:', error)
    }
  } else {
    console.info('CI is not true and CF_PAGES metadata is unset; skipping the dashboard tag fetch.', {
      ci: process.env.CI ?? null,
    })
  }

  try {
    const exact = execFileSync('git', ['tag', '--points-at', 'HEAD', 'v[0-9]*', '--sort=-version:refname'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] })
      .split(/\r?\n/)[0]
      ?.trim()
    if (exact) return exact
    const nearest = execFileSync('git', ['describe', '--tags', '--abbrev=0', '--match', 'v[0-9]*'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim()
    if (nearest) return nearest
  } catch (error) {
    // Fall back when no release tag exists in the checkout.
    console.warn('Could not determine dashboard version from Git tags:', error)
  }
  return 'dev'
}

export default defineConfig({
  plugins: [react()],
  define: {
    __DASHBOARD_COMMIT__: JSON.stringify(dashboardCommit()),
    __DASHBOARD_VERSION__: JSON.stringify(dashboardVersion()),
  },
  server: { host: '0.0.0.0' },
  preview: { host: '0.0.0.0' },
})
