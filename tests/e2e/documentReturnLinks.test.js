import { test, expect } from '@playwright/test'

const routes = ['/impressum', '/imprint', '/datenschutz', '/privacy', '/kontakt', '/contact', '/kontakt-erfolg', '/contact-success', '/docs/user-documentation.html']

for (const route of routes) {
  test(`[E00306] returns to game from both ends of ${route} without browser chrome`, async({ browser, baseURL }) => {
    const context = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, javaScriptEnabled: false })
    const page = await context.newPage()
    for (const position of [0, 1]) {
      await page.goto(route)
      const links = page.locator('a.game-back-link')
      await expect(links).toHaveCount(2)
      const link = links.nth(position)
      await link.scrollIntoViewIfNeeded()
      await expect(link).toBeVisible()
      expect((await link.boundingBox()).height).toBeGreaterThanOrEqual(44)
      await link.click()
      await expect(page).toHaveURL(new URL('/', page.url()).href)
    }
    await context.close()
  })
}

test('[E00307] PWA legal overlay pauses and returns to the same game document', async({ page }) => {
  await page.goto('/privacy')
  await page.setContent('<link rel="stylesheet" href="/styles/modals.css"><button id="pauseBtn"><span class="play-pause-icon">⏸</span></button><a id="legal" href="/privacy" target="_blank">Privacy</a><div id="userDocsModal" class="user-docs-modal hidden"><div class="user-docs-modal__dialog"><h2 id="userDocsTitle"></h2><button id="userDocsCloseBtn">Back to game</button><iframe id="userDocsFrame" class="user-docs-modal__frame"></iframe></div></div>')
  await page.evaluate(async() => {
    document.body.classList.add('pwa-standalone')
    const { gameState } = await import('/src/gameState.js')
    gameState.gamePaused = false
    const { initUserDocs } = await import('/src/ui/userDocs.js')
    initUserDocs()
    window.documentSentinel = 'same game'
  })
  await page.locator('#legal').click()
  await expect(page.locator('#userDocsModal')).toBeVisible()
  expect(await page.evaluate(async() => (await import('/src/gameState.js')).gameState.gamePaused)).toBe(true)
  await page.frameLocator('#userDocsFrame').locator('.game-back-link').first().click()
  await expect(page.locator('#userDocsModal')).toBeHidden()
  expect(await page.evaluate(() => window.documentSentinel)).toBe('same game')
})
