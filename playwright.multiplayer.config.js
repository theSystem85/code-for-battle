import { defineConfig } from '@playwright/test'

const headless = process.env.PLAYWRIGHT_MULTIPLAYER_MODE === 'headless'
if (headless) {
  // Always isolate the scheduled test from hosted Netlify and developer ports.
  process.env.PLAYWRIGHT_BASE_URL = 'http://127.0.0.1:4191'
  process.env.PLAYWRIGHT_NETLIFY_DEV = '0'
  process.env.PLAYWRIGHT_SKIP_WEB_SERVER = '0'
  process.env.PLAYWRIGHT_HEADED = '0'
}

const { default: base } = await import('./playwright.config.js')
export default defineConfig({
  ...base,
  testMatch: ['**/multiplayerNetlifyFourParty.test.js', '**/multiplayerRematch.test.js', '**/multiplayerOwnerNotifications.test.js'],
  testIgnore: [],
  projects: base.projects.filter(project => project.name === 'chromium-slow').map(project => ({
    ...project,
    grep: headless ? /E00319|E09228|E09580/ : /E00074|E00075/
  })),
  workers: 1,
  webServer: headless ? {
    command: 'node scripts/e2e-multiplayer-local.mjs',
    url: 'http://127.0.0.1:4191',
    reuseExistingServer: false,
    timeout: 120000
  } : base.webServer
})
