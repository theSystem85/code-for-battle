import { defineConfig, devices } from '@playwright/test'

const useNetlifyDev = process.env.PLAYWRIGHT_NETLIFY_DEV === '1'
const runHeaded = process.env.PLAYWRIGHT_HEADED === '1' || useNetlifyDev
const headlessE2eMuteAudio = !runHeaded
const baseURL = process.env.PLAYWRIGHT_BASE_URL || (useNetlifyDev ? 'http://localhost:8888' : 'http://localhost:5173')
const skipWebServer = process.env.PLAYWRIGHT_SKIP_WEB_SERVER === '1' || process.env.IOS_EMULATOR_BENCHMARK === '1'
const webServerCommand = process.env.PLAYWRIGHT_WEB_SERVER_COMMAND || (useNetlifyDev
  ? 'npx netlify dev --port 8888'
  : headlessE2eMuteAudio
    ? 'VITE_HEADLESS_E2E_MUTE_AUDIO=1 npm run dev'
    : 'npm run dev')
const launchArgs = ['--mute-audio']
const storageState = headlessE2eMuteAudio ? './tests/e2e/headlessMutedStorageState.json' : undefined
const onCi = !!process.env.CI
// Non-simulation specs stay inside a minute. @slow keeps the previous 120s
// budget; @flaky gets that same budget and one extra CI retry. Specs may
// still call test.setTimeout when they need longer. TEST-fe7e7646a7764942b85cf2bba9f0f8e6
export const E2E_DEFAULT_TIMEOUT_MS = 60 * 1000
export const E2E_SLOW_TIMEOUT_MS = 120 * 1000
const outputDir = process.env.PLAYWRIGHT_OUTPUT_DIR || 'test-results'
const desktopChrome = { ...devices['Desktop Chrome'] }

/**
 * Playwright Configuration for RTS Game E2E Tests
 * @see https://playwright.dev/docs/test-configuration
 */
export default defineConfig({
  testDir: './tests/e2e',
  // Native narration playback needs its own app-audio-enabled server.
  testIgnore: ['**/tutorialRecordedNarration.test.js', '**/multiplayerNetlifyFourParty.test.js', '**/multiplayerOwnerNotifications.test.js', '**/cfbSupervisedOwnerView.test.js', '**/multiplayerFlareCarpet.test.js', '**/multiplayerManualWait.test.js', '**/multiplayerPerkAuthority.test.js', '**/multiplayerOrbitalAuthority.test.js', '**/multiplayerOrbitalOrderUi.test.js', '**/multiplayerOrbitalNpcNominal.test.js', '**/multiplayerOrbitalNpcOnly.test.js', '**/multiplayerGuestOrbitalLaunch.test.js'],
  /* Run tests in files in parallel */
  fullyParallel: true,
  /* Fail the build on CI if you accidentally left test.only in the source code */
  forbidOnly: !!process.env.CI,
  /* One CI retry. @flaky uses two, via the chromium-flaky project. */
  retries: onCi ? 1 : 0,
  /* Two workers on CI. Local runs keep Playwright's default. */
  workers: onCi ? 2 : undefined,
  /* Blob reports on CI so the nightly job can merge shards. */
  reporter: onCi ? [['blob'], ['line']] : 'html',
  outputDir,
  /* Shared settings for all the projects below */
  use: {
    /* Base URL to use in actions like `await page.goto('/')` */
    baseURL,
    headless: !runHeaded,
    storageState,
    /* Collect trace when retrying the failed test */
    trace: 'on-first-retry',
    /* Capture screenshot on failure */
    screenshot: 'only-on-failure',
    /* Video recording on failure */
    video: 'on-first-retry',
    launchOptions: {
      ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
        ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH }
        : {}),
      args: launchArgs
    }
  },

  /* Configure projects for major browsers.
     Do not pass --project=chromium when a spec may be @slow or @flaky:
     those tags run in their own projects so the timeout and retry stay correct. */
  projects: [
    {
      name: 'chromium',
      use: desktopChrome,
      grepInvert: /@slow|@flaky/,
      timeout: E2E_DEFAULT_TIMEOUT_MS,
      retries: onCi ? 1 : 0
    },
    {
      name: 'chromium-slow',
      use: desktopChrome,
      grep: /@slow/,
      grepInvert: /@flaky/,
      timeout: E2E_SLOW_TIMEOUT_MS,
      retries: onCi ? 1 : 0
    },
    {
      name: 'chromium-flaky',
      use: desktopChrome,
      grep: /@flaky/,
      timeout: E2E_SLOW_TIMEOUT_MS,
      retries: onCi ? 2 : 0
    }
  ],

  /* Run your local dev server before starting the tests */
  webServer: skipWebServer ? undefined : {
    command: webServerCommand,
    url: baseURL,
    reuseExistingServer: !process.env.CI,
    timeout: useNetlifyDev ? 180 * 1000 : 120 * 1000
  },

  /* Global timeout for each test. @slow and @flaky projects raise this. */
  timeout: E2E_DEFAULT_TIMEOUT_MS,

  /* Expect timeout for assertions */
  expect: {
    timeout: 10000
  }
})
