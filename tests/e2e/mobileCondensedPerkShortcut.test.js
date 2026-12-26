import { expect, test } from '@playwright/test'
import { waitForLoadingScreenHidden } from './helpers/loadingScreen.js'

test.describe('Condensed portrait Perks shortcut', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, reducedMotion: 'reduce' })

  test('[E13418] original star chip opens real research menu and all four separately unlocked orbital build buttons', async({ page, context }, info) => {
    await page.addInitScript(() => {
      localStorage.setItem('rts_tutorial_settings', JSON.stringify({ showTutorial: false, speechEnabled: false }))
      localStorage.setItem('rts_tutorial_progress', JSON.stringify({ completed: true, stepIndex: 0 }))
    })
    await page.goto('/?seed=31')
    await page.waitForFunction(() => window.gameInstance?.gameLoop && window.gameInstance?.eventHandlers)
    await waitForLoadingScreenHidden(page)
    const skip = page.getByRole('button', { name: 'Skip tutorial', exact: true })
    if (await skip.isVisible()) await skip.click()
    await page.evaluate(async() => {
      document.getElementById('benchmarkModalCloseBtn')?.click()
      window.qaSkipVideos = window.setInterval(() => document.querySelector('#video-overlay.show .skip-video-btn')?.click(), 300)
      await (await import('/src/saveGame.js')).loadGame('builtin:Full_Base_Test')
    })
    await waitForLoadingScreenHidden(page)
    await page.waitForFunction(() => !document.body.classList.contains('game-loading') &&
      ['technologyResearchCenter', 'rocketLaunchBase', 'spaceshipFactory'].every(type =>
        window.gameState.buildings.some(b => b.type === type && b.owner === window.gameState.humanPlayer && b.health > 0)))
    // Transparent built-in local QA save; grant research stars only.
    await page.evaluate(async() => {
      const state = window.gameState
      state.perks.owners[state.humanPlayer] = { earned: 0, spent: 0, owned: [], log: [] }
      const { adjustPerkStars } = await import('/src/perks/perkState.js')
      adjustPerkStars(state.humanPlayer, 18)
      window.gameInstance.productionController.syncTechTreeWithBuildings()
    })
    await page.evaluate(() => { clearInterval(window.qaSkipVideos); delete window.qaSkipVideos })
    const body = page.locator('body')
    const chip = page.locator('#perkStarChip')
    const menu = page.locator('#perkStarMenu')
    const research = menu.locator('[data-perk-tree="research"]')
    await expect(body).toHaveClass(/sidebar-condensed/)
    await expect(chip).toHaveCount(1)
    await expect(chip).toHaveText('★ 18')
    await expect(page.locator('#mobilePortraitHud > .perk-star-control > #perkStarChip')).toHaveCount(1)
    const chipBox = await chip.evaluate(el => {
      const { left, top, width, height } = el.getBoundingClientRect()
      return { x: left, y: top, width, height }
    })
    expect(chipBox.x).toBeGreaterThanOrEqual(0)
    expect(chipBox.x + chipBox.width).toBeLessThanOrEqual(390)
    expect(chipBox.y).toBeGreaterThanOrEqual(44)
    expect(chipBox.height).toBeGreaterThanOrEqual(40)
    expect(await chip.evaluate(el => {
      const r = el.getBoundingClientRect()
      return el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2))
    })).toBe(true)
    await page.screenshot({ path: info.outputPath('condensed-perk-chip.png'), animations: 'disabled' })
    // Browser real touch, not DOM .click(); chip pulses while research is affordable.
    await page.touchscreen.tap(chipBox.x + chipBox.width / 2, chipBox.y + chipBox.height / 2)
    await expect(menu).toBeVisible()
    await expect(research).toBeVisible()
    await page.screenshot({ path: info.outputPath('condensed-perk-menu.png'), animations: 'disabled' })
    await page.waitForTimeout(350)
    const menuBox = await research.evaluate(el => {
      const r = el.getBoundingClientRect()
      return { x: r.left + r.width / 2, y: r.top + r.height / 2,
        hit: el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)) }
    })
    expect(menuBox.hit).toBe(true)
    await page.touchscreen.tap(menuBox.x, menuBox.y)
    await expect(page.getByRole('heading', { name: 'Research Perks' })).toBeVisible()
    const ids = ['tc.foundation', 'tc.orbit', 'tc.orbit.solar', 'tc.orbit.compute', 'tc.orbit.observation', 'tc.orbit.broadband']
    await page.screenshot({ path: info.outputPath('research-perks.png'), animations: 'disabled' })
    const session = await context.newCDPSession(page)
    try {
      for (const id of ids) {
        const node = page.locator(`[data-perk-id="${id}"]`)
        await expect(node).toBeVisible()
        const badge = node.locator('.perk-node__badge')
        // Reach wider research siblings through the real touch-pan surface.
        for (let attempt = 0; attempt < 4; attempt++) {
          const box = await badge.boundingBox()
          const center = box.x + box.width / 2
          if (center >= 44 && center <= 346) break
          const delta = Math.max(-145, Math.min(145, (center - 195) / 1.2))
          await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 195, y: 730 }] })
          for (let i = 1; i <= 5; i++) {
            await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 195 - delta * i / 5, y: 730 }] })
          }
          await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
        }
        const box = await badge.boundingBox()
        expect(await badge.evaluate(el => {
          const r = el.getBoundingClientRect()
          return el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2))
        })).toBe(true)
        await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }] })
        await expect(node).toHaveClass(/is-owned/, { timeout: 8000 })
        await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
      }
    } finally { await session.detach() }
    await page.screenshot({ path: info.outputPath('research-perks-unlocked.png'), animations: 'disabled' })
    await page.getByRole('button', { name: 'Close perk tree' }).tap()

    const buildingsTab = page.locator('#productionTabs .tab-button[data-tab="buildings"]')
    if (!await buildingsTab.evaluate(el => el.classList.contains('active'))) await page.locator('#mobileCategoryToggle').tap()
    const cards = [['civilianSolarArray', 'solar'], ['civilianComputeStation', 'compute'],
      ['civilianEarthObservation', 'observation'], ['civilianBroadbandRelay', 'broadband']]
    for (const [type, name] of cards) {
      const button = page.locator(`[data-building-type="${type}"]`)
      await expect(button).toBeVisible()
      await expect(button).not.toHaveClass(/disabled/)
      await button.scrollIntoViewIfNeeded()
      await expect.poll(() => button.locator('img').evaluate(img => img.complete && img.naturalWidth > 0)).toBe(true)
      await page.screenshot({ path: info.outputPath(`${name}-build-button.png`), animations: 'disabled' })
    }

    // Expanding the sidebar restores the exact original order and one chip.
    const swipe = await context.newCDPSession(page)
    try {
      await swipe.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 3, y: 260 }] })
      for (const x of [25, 55, 90, 135, 180]) {
        await swipe.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: 260 }] })
      }
      await swipe.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    } finally { await swipe.detach() }
    await expect(body).not.toHaveClass(/sidebar-condensed/)
    await expect(page.locator('#sidebarStatusRow > .perk-star-control > #perkStarChip')).toHaveCount(1)
    expect(await chip.evaluate(el => el.parentElement.nextElementSibling?.id)).toBe('offlineModeButton')
    await expect(menu).toBeHidden()
  })
})
