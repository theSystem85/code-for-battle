import { test, expect } from '@playwright/test'

// Run with npm run test:e2e:native against the actual packaged entry point.
test('[E99821] startup uses browser offline controls or a bundled game with background pause', async({ page }) => {
  const bundled = process.env.CFB_NATIVE_PREVIEW === '1'
  await page.route('**/*', route => {
    const url = new URL(route.request().url())
    return ['localhost', '127.0.0.1'].includes(url.hostname) ? route.continue() : route.abort()
  })
  const errors = []
  const requests = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('request', request => requests.push(new URL(request.url()).pathname))
  await page.addInitScript(() => localStorage.setItem('cfb-story-intro-v1', 'seen'))
  await page.goto('/?seed=23&size=64&players=1&tutorial=0')
  await expect(page.locator('#loadingScreen')).toHaveClass(/loading-screen--hidden/)
  await expect.poll(() => page.evaluate(() => Boolean(window.gameState?.gameStarted))).toBe(true)
  await expect(page.locator('#gameCanvas')).toBeVisible()
  if (!bundled) {
    await expect(page.locator('#offlineModeButton')).toBeVisible()
    await expect(page.locator('link[rel="manifest"]')).toHaveAttribute('href', '/site.webmanifest')
    expect(errors).toEqual([])
    return
  }
  await expect(page.locator('#offlineModeButton')).toBeHidden()
  await expect(page.locator('#multiplayerSettings')).toBeHidden()
  expect(await page.evaluate(() => navigator.serviceWorker.getRegistrations().then(list => list.length))).toBe(0)
  expect(requests).not.toContain('/build-info.json')
  expect(requests).not.toContain('/sw.js')
  const paused = await page.evaluate(() => {
    if (window.gameState.gamePaused) document.getElementById('pauseBtn').click()
    const playing = !window.gameState.gamePaused
    window.dispatchEvent(new Event('pagehide'))
    window.dispatchEvent(new Event('pageshow'))
    return playing && window.gameState.gamePaused
  })
  expect(paused).toBe(true)
  expect(errors).toEqual([])
})

test.describe('native portrait safe-area controls', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 })

  test('[E98412] bundled portrait lifts production above horizontal resource controls and safe inset', async({ page }, info) => {
    const bundled = process.env.CFB_NATIVE_PREVIEW === '1'
    await page.addInitScript(() => {
      localStorage.setItem('cfb-story-intro-v1', 'seen')
      localStorage.setItem('rts_tutorial_settings', JSON.stringify({ showTutorial: false, speechEnabled: false }))
    })
    await page.goto('/?seed=11&size=64&players=1&tutorial=0')
    await expect(page.locator('#loadingScreen')).toHaveClass(/loading-screen--hidden/)
    await expect(page.locator('body')).toHaveClass(/mobile-portrait/)
    await expect(page.locator('body')).toHaveClass(/sidebar-condensed/)
    if (bundled) await expect(page.locator('body')).toHaveClass(/native-shell/)
    else await expect(page.locator('body')).not.toHaveClass(/native-shell/)
    // Browser emulation does not set OS safe insets. Use physical iPhone
    // 14 Pro Max portrait values and zero/small insets for native Android.
    const sizes = bundled ? [
      { width: 430, height: 932, bottom: 34, top: 59 },
      { width: 390, height: 844, bottom: 34, top: 59 },
      { width: 390, height: 844, bottom: 12, top: 24 },
      { width: 320, height: 740, bottom: 0, top: 0 }
    ] : [{ width: 390, height: 844, bottom: 34, top: 59 }]
    for (const { width, height, bottom, top } of sizes) {
      await page.setViewportSize({ width, height })
      await page.evaluate(({ bottom, top }) => {
        let fixture = document.getElementById('test-native-insets')
        if (!fixture) {
          fixture = document.createElement('style')
          fixture.id = 'test-native-insets'
          document.head.appendChild(fixture)
        }
        fixture.textContent = `body { --safe-area-bottom: ${bottom}px !important; --safe-area-top: ${top}px !important; }`
      }, { bottom, top })
      if (bundled) await expect.poll(() => page.evaluate(() =>
        document.getElementById('mobilePortraitActions').getBoundingClientRect().bottom <= document.getElementById('productionArea').getBoundingClientRect().top + 1
      )).toBe(true)
      const bounds = await page.evaluate(() => {
        const get = selector => document.querySelector(selector).getBoundingClientRect().toJSON()
        const style = selector => window.getComputedStyle(document.querySelector(selector))
        return { build: get('#productionArea'), status: get('#mobileStatusBar'), money: get('#mobileMoneyValue'), energy: get('#mobileEnergyValue'), actions: get('#mobilePortraitActions'), perks: get('#mobilePortraitHud .perk-star-chip'), bar: get('#mobileMoneyBar'), moneyTrack: get('#mobileMoneyTrack'), direction: style('#mobileStatusBar').flexDirection, transform: style('#mobileMoneyValue').transform }
      })
      if (bundled) {
        expect(bounds.direction).toBe('row')
        expect(bounds.transform).toBe('none')
        expect(bounds.status.height).toBeCloseTo(Math.max(bottom, 24), 0)
        expect(bounds.status.bottom).toBeCloseTo(height, 0)
        expect(bounds.build.bottom).toBeLessThanOrEqual(bounds.status.top + 1)
        expect(bounds.money.bottom).toBeLessThanOrEqual(height - Math.max(3, bottom - 21) + 1)
        expect(bounds.energy.bottom).toBeLessThanOrEqual(height - Math.max(3, bottom - 21) + 1)
        expect(bounds.money.left).toBeGreaterThanOrEqual(11)
        expect(bounds.energy.right).toBeLessThanOrEqual(width - 11)
        expect(bounds.money.width).toBeGreaterThan(50)
        expect(bounds.energy.width).toBeGreaterThan(50)
        expect(bounds.money.height).toBeGreaterThanOrEqual(17)
        if (bottom === 34) {
          expect(bounds.money.top).toBeGreaterThan(height - bottom)
          expect(bounds.energy.top).toBeGreaterThan(height - bottom)
          expect(bounds.money.right).toBeLessThanOrEqual(width / 2 - 70)
          expect(bounds.energy.left).toBeGreaterThanOrEqual(width / 2 + 70)
        } else expect(bounds.money.right).toBeLessThanOrEqual(bounds.energy.left + 1)
        expect(bounds.actions.bottom).toBeLessThanOrEqual(bounds.build.top + 1)
        expect(bounds.perks.top).toBeGreaterThanOrEqual(top)
        expect(bounds.perks.top).toBeLessThanOrEqual(top + 4)
        expect(bounds.perks.left).toBeLessThanOrEqual(6)
        expect(bounds.perks.height).toBeLessThan(35)
        expect(bounds.bar.height).toBeCloseTo(bounds.moneyTrack.height, 0)
      } else {
        expect(bounds.direction).toBe('column')
        expect(bounds.transform).not.toBe('none')
        expect(bounds.perks.top).toBeGreaterThanOrEqual(110)
      }
      await page.screenshot({ path: info.outputPath(`safe-area-portrait-${width}-${bottom}.png`) })
    }
    await page.locator('#mobilePortraitHud .perk-star-chip').tap()
    await expect(page.locator('.perk-star-menu')).toBeVisible()
  })
})

test('[E98420] native shell loads all bundled Rajdhani font weights offline', async({ page }) => {
  test.skip(process.env.CFB_NATIVE_PREVIEW !== '1', 'Requires the native build')
  const externalRequests = []
  await page.route('**/*', route => {
    const url = new URL(route.request().url())
    if (['localhost', '127.0.0.1'].includes(url.hostname)) return route.continue()
    externalRequests.push(url.origin)
    return route.abort()
  })
  await page.addInitScript(() => localStorage.setItem('cfb-story-intro-v1', 'seen'))
  await page.goto('/?seed=23&size=64&players=1&tutorial=0')
  const weights = await page.evaluate(async() => {
    const values = []
    for (const weight of [400, 500, 600, 700]) {
      const [face] = await document.fonts.load(`${weight} 20px Rajdhani`, 'Code for Battle 123')
      values.push([face?.family?.replace(/['"]/g, ''), face?.weight, face?.status])
    }
    return values
  })
  expect(weights).toEqual([400, 500, 600, 700].map(weight => ['Rajdhani', String(weight), 'loaded']))
  expect(externalRequests.filter(url => url.includes('fonts.google'))).toEqual([])
  const bodyFont = await page.locator('body').evaluate(body => window.getComputedStyle(body).fontFamily)
  expect(bodyFont).toContain('Rajdhani')
})
