import { devices, expect, test } from '@playwright/test'

test('[E00108] available update stays in the sidebar before the perk and Online/Offline controls', { tag: ['@smoke'] }, async({ page }) => {
  await page.route(/\.(?:mp3|ogg|wav)(?:\?|$)/i, route => route.abort())
  await page.goto('/?seed=41&size=64&players=2&oreFields=8')
  await page.waitForFunction(() => window.gameState?.gameStarted && window.gameInstance?.gameLoop)
  await page.evaluate(async() => {
    const { applyOfflineModeDom, offlineModeCopy } = await import('/src/pwa/offlineController.js')
    applyOfflineModeDom({ updatePrompt: document.getElementById('offlineUpdatePrompt') }, {
      ...offlineModeCopy('en'), updateAvailable: true
    })
  })
  const prompt = page.locator('#offlineUpdatePrompt')
  await expect(prompt).toBeVisible()
  await expect(page.locator('#sidebarStatusRow > #offlineUpdatePrompt + .perk-star-control + #offlineModeButton')).toHaveCount(1)
  await expect(page.locator('#offlineUpdateReload')).toHaveCount(1)
  await expect(page.locator('#sidebarStatusRow > #offlineModeButton + #policiesBtn')).toHaveCount(1)
  const bounds = await page.locator('#offlineUpdateReload').boundingBox()
  const offline = await page.locator('#offlineModeButton').boundingBox()
  const perk = await page.locator('#perkStarChip').boundingBox()
  const sidebar = await page.locator('#sidebar').boundingBox()
  expect(bounds.x).toBeGreaterThanOrEqual(sidebar.x)
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(sidebar.x + sidebar.width)
  expect(bounds.y + bounds.height).toBeLessThanOrEqual(perk.y)
  expect(perk.x + perk.width).toBeLessThanOrEqual(offline.x)
  expect(bounds.y).toBeGreaterThanOrEqual(sidebar.y)
  expect(await prompt.evaluate(element => window.getComputedStyle(element).position)).toBe('static')
})


test('[E09999] policies remain accessible in the desktop status row and mobile actions', async({ page, browser }) => {
  test.setTimeout(180_000)
  await page.route(/\.(?:mp3|ogg|wav)(?:\?|$)/i, route => route.abort())
  await page.goto('/?seed=41&size=64&players=2&oreFields=8')
  await page.waitForFunction(() => window.gameState?.gameStarted)
  const statusRow = page.locator('#sidebarStatusRow')
  await expect(statusRow.locator('#policiesBtn')).toBeVisible()
  const policy = await page.locator('#policiesBtn').boundingBox()
  const online = await page.locator('#offlineModeButton').boundingBox()
  const perk = await page.locator('#perkStarChip').boundingBox()
  const sidebar = await page.locator('#sidebar').boundingBox()
  expect(perk.x + perk.width).toBeLessThanOrEqual(online.x)
  expect(online.x + online.width).toBeLessThanOrEqual(policy.x)
  expect(policy.x + policy.width).toBeLessThanOrEqual(sidebar.x + sidebar.width)
  await page.locator('#policiesBtn').click()
  await expect(page.locator('#policiesBtn')).toHaveAttribute('aria-expanded', 'true')
  await page.keyboard.press('Escape')

  const mobile = await browser.newContext({ ...devices['iPhone 13'], storageState: undefined })
  try {
    const mobilePage = await mobile.newPage()
    await mobilePage.route(/\.(?:mp3|ogg|wav)(?:\?|$)/i, route => route.abort())
    await mobilePage.goto('/?seed=41&size=64&players=2&oreFields=8')
    await mobilePage.waitForFunction(
      () => window.gameState?.gameStarted && window.gameInstance?.gameLoop,
      null,
      { timeout: 120_000 }
    )
    await expect(mobilePage.locator('body')).toHaveClass(/mobile-portrait/)
    await expect(mobilePage.locator('#actions #policiesBtn')).toHaveCount(1)
    await expect(mobilePage.locator('#actions #mobileSidebarMenuBtn')).toHaveCount(1)
    await expect(mobilePage.locator('#actions #mobileSidebarMenuBtn')).toBeHidden()
    await expect(mobilePage.locator('#actions #powerDisconnectBtn')).toBeVisible()
    await expect(mobilePage.locator('#actions #repairBtn')).toHaveCount(1)
    await expect(mobilePage.locator('#actions #sellBtn')).toHaveCount(1)
    await expect(mobilePage.locator('body')).toHaveClass(/sidebar-condensed/)
    await expect(mobilePage.locator('#actions #policiesBtn')).toBeVisible()
    await mobilePage.evaluate(() => {
      const TouchCtor = window.Touch
      const TouchEventCtor = window.TouchEvent
      const touchAt = (x, y, id = 1) => {
        const target = document.elementFromPoint(x, y) || document.body
        return new TouchCtor({
          identifier: id,
          target,
          clientX: x,
          clientY: y,
          pageX: x,
          pageY: y
        })
      }
      const fire = (type, touches, changed) => {
        document.dispatchEvent(new TouchEventCtor(type, {
          bubbles: true,
          cancelable: true,
          touches,
          changedTouches: changed,
          targetTouches: touches
        }))
      }
      fire('touchstart', [touchAt(8, 300)], [touchAt(8, 300)])
      fire('touchmove', [touchAt(85, 300)], [touchAt(85, 300)])
      fire('touchend', [], [touchAt(85, 300)])
    })
    await expect(mobilePage.locator('body')).not.toHaveClass(/sidebar-condensed/)
    await expect(mobilePage.locator('#actions #policiesBtn')).toBeVisible()

  } finally {
    await mobile.close()
  }
})
