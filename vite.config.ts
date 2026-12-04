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

function dashboardVersion(): string {
  const configured = process.env.DASHBOARD_VERSION?.trim() || process.env.VITE_DASHBOARD_VERSION?.trim()
  if (configured) {
    return configured
  }

  try {
    const exact = execFileSync('git', ['tag', '--points-at', 'HEAD', 'v[0-9]*', '--sort=-version:refname'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
      .split(/\r?\n/)[0]
      ?.trim()
    if (exact) return exact
    const nearest = execFileSync('git', ['describe', '--tags', '--abbrev=0', '--match', 'v[0-9]*'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
    if (nearest) return nearest
  } catch {
    // Fall back when no release tag exists in the checkout.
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
