import config, { E2E_SLOW_TIMEOUT_MS } from './playwright.config.js'

const narrationProject = { ...config.projects[0], timeout: E2E_SLOW_TIMEOUT_MS, retries: 0 }
delete narrationProject.grep
delete narrationProject.grepInvert

// Keep the ordinary headless suite silent, but exercise real media decoding and
// ended events here. The test also asserts the app's mute guard is disabled.
// Narration stays on the previous 120s budget and is not split by e2e tags.
export default {
  ...config,
  timeout: E2E_SLOW_TIMEOUT_MS,
  projects: [narrationProject],
  testIgnore: [],
  testMatch: '**/tutorialRecordedNarration.test.js',
  workers: 1,
  webServer: config.webServer && {
    ...config.webServer,
    command: 'VITE_HEADLESS_E2E_MUTE_AUDIO=0 npm run dev',
    reuseExistingServer: false
  },
  use: {
    ...config.use,
    launchOptions: {
      ...config.use.launchOptions,
      ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
        ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH }
        : {})
    }
  }
}
