import { defineConfig } from '@playwright/test'

const port = Number(process.env.CFB_LOCAL_MULTIPLAYER_TEST_PORT || 4191)
if (!Number.isInteger(port) || port < 4191 || port > 4399 || port === 4192) throw new Error('Invalid isolated test port')
const localURL = `http://127.0.0.1:${port}`
const headless = process.env.PLAYWRIGHT_MULTIPLAYER_MODE === 'headless'
if (headless) {
  // Always isolate the scheduled test from hosted Netlify and developer ports.
  process.env.PLAYWRIGHT_BASE_URL = localURL
  process.env.PLAYWRIGHT_NETLIFY_DEV = '0'
  process.env.PLAYWRIGHT_SKIP_WEB_SERVER = '0'
  process.env.PLAYWRIGHT_HEADED = '0'
}

const { default: base } = await import('./playwright.config.js')
export default defineConfig({
  ...base,
  testMatch: ['**/multiplayerNetlifyFourParty.test.js', '**/multiplayerRematch.test.js', '**/multiplayerOwnerNotifications.test.js', '**/cfbSupervisedOwnerView.test.js', '**/multiplayerFlareCarpet.test.js', '**/multiplayerManualWait.test.js', '**/multiplayerPerkAuthority.test.js', '**/multiplayerOrbitalAuthority.test.js', '**/multiplayerOrbitalOrderUi.test.js', '**/multiplayerOrbitalNpcNominal.test.js', '**/multiplayerGuestOrbitalLaunch.test.js', '**/multiplayerOrbitalNpcOnly.test.js'],
  testIgnore: [],
  projects: base.projects.filter(project => project.name === 'chromium-slow').map(project => ({
    ...project,
    grep: headless ? /E00319|E09228|E09580|E09380|E09593|E09655|E09621|E09630|E09750|E09751|E13846|E13860|E13861|E13862|E13863|E14010/ : /E00074|E00075/
  })),
  workers: 1,
  ...(process.env.CFB_LOCAL_MULTIPLAYER_TEST_PORT ? { use: { ...base.use, launchOptions: { ...base.use.launchOptions, args: [...(base.use.launchOptions?.args || []), '--disable-gpu'] } } } : {}),
  webServer: headless ? {
    command: 'node scripts/e2e-multiplayer-local.mjs',
    url: localURL,
    reuseExistingServer: false,
    timeout: 120000
  } : base.webServer
})
