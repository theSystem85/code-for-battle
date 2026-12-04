import { expect, test } from '@playwright/test'

test('[E00303] preserves a Safari-style rejection message and incident context across reload', { tag: ['@smoke'] }, async({ page }) => {
  await page.route('**/error-report-fixture', route => route.fulfill({
    contentType: 'text/html',
    body: `
      <button id="sessionErrorsLink">Browser error report</button>
      <div id="loadingScreen" data-phase="assets"><p id="loadingScreenDetail">Preparing sprites</p></div>
      <div class="swipe-picker"></div>
      <script type="module">
        import { installSessionErrorReport } from '/src/pwa/sessionErrors.js'
        installSessionErrorReport()
        document.body.dataset.ready = 'true'
      </script>
    `
  }))
  await page.goto('/error-report-fixture')
  await expect(page.locator('body')).toHaveAttribute('data-ready', 'true')
  await page.evaluate(() => {
    window.gameState = {
      frameCount: 42,
      gamePaused: true,
      renderStats: { gpuOverlay: { backend: 'webgl' }, mapChunks: { terrainResidentBytes: 18950820 } }
    }
    const reason = new Error('Camera demand superseded')
    reason.name = 'AbortError'
    reason.stack = 'cancel@https://example.test/assets/main-123.js:325:93671'
    window.dispatchEvent(new window.PromiseRejectionEvent('unhandledrejection', {
      promise: Promise.resolve(),
      reason
    }))
  })
  await page.evaluate(async() => {
    const loadingModule = '/src/ui/loadingScreen.js'
    const { showLoadingScreen, hideLoadingScreen } = await import(loadingModule)
    const session = showLoadingScreen({ phase: 'map', detail: 'Preparing map graphics' })
    hideLoadingScreen(session)
  })
  await page.getByRole('button', { name: 'Browser error report' }).click()
  const report = page.getByRole('textbox', { name: 'Recorded browser errors' })
  await expect(report).toHaveValue(/Camera demand superseded/)
  await expect(report).toHaveValue(/Loading screen #1 shown · map · Preparing map graphics/)
  await expect(report).toHaveValue(/Loading screen #1 hidden · map/)
  expect((await report.inputValue()).match(/Document started/g)).toHaveLength(1)
  await page.reload()
  await expect(page.locator('body')).toHaveAttribute('data-ready', 'true')
  await page.getByRole('button', { name: 'Browser error report' }).click()
  await expect(report).toHaveValue(/Browser tab.*navigate/)
  await expect(report).toHaveValue(/unhandledrejection AbortError: Camera demand superseded\ncancel@https:\/\/example\.test/)
  await expect(report).toHaveValue(/loading=assets \(Preparing sprites\).*frame=42.*renderer=webgl.*terrain resident=18950820 B.*Swipe to Code open/)
  await expect(report).toHaveValue(/Loading screen #1 hidden · map[\s\S]*Document started.* · reload · /)
})
