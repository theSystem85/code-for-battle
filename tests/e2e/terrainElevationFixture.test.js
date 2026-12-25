// FEAT-4876a677595045ad8d7b27d0f6b36866 / FEAT-0a09eb999bf5412eae0003d7b348e245
// Browser verification for the opt-in decorative terrain elevation fixture.
// The fixture is a local single-player visual test only: it never changes
// gameplay state. These specs load the deterministic fixture map (seed 212,
// 64x64, 2 players), point the camera at the authored patches and capture
// evidence at a fixed zoom plus pan/scroll offsets.
import { expect, test } from '@playwright/test'

const FIXTURE_URL = '/?terrainElevationTest&seed=212&size=64&players=2'
// Desktop overview of the authored fixture area (southeast quadrant).
const DESKTOP_SCROLL = { x: 260, y: 1178 }
// Phone view centered on the road-crossing bowl at tile (41, 55.5); y sits at
// the legal maximum scroll so the 64-tile map edge stays in frame.
const PHONE_SCROLL = { x: 1117, y: 1204 }

async function readFixtureDiagnostics(page) {
  return page.evaluate(() => {
    const diagnostics = window.terrainElevationFixture
    if (!diagnostics) return null
    return {
      enabled: diagnostics.enabled,
      queryParam: diagnostics.queryParam,
      baked: diagnostics.baked,
      drawn: diagnostics.drawn,
      culled: diagnostics.culled,
      skipped: diagnostics.skipped,
      patchIds: [...diagnostics.patchIds],
      rects: diagnostics.lastScreenRects.map(rect => ({ ...rect }))
    }
  })
}

async function waitForFrames(page, count = 3) {
  await page.evaluate(amount => new Promise(resolve => {
    let remaining = amount
    const step = () => {
      remaining -= 1
      if (remaining <= 0) resolve()
      else requestAnimationFrame(step)
    }
    requestAnimationFrame(step)
  }), count)
}

async function openFixtureGame(page, testInfo) {
  test.setTimeout(120000)
  await page.addInitScript(() => {
    localStorage.setItem('rts_tutorial_settings', JSON.stringify({ showTutorial: false, speechEnabled: false }))
    localStorage.setItem('rts_tutorial_progress', JSON.stringify({ completed: true, stepIndex: 0 }))
  })
  await page.goto(FIXTURE_URL)
  await page.waitForFunction(() => window.gameState?.gameStarted)
  await page.locator('#loadingScreen').waitFor({ state: 'hidden', timeout: 60000 })
  await page.evaluate(async() => {
    document.getElementById('benchmarkModalCloseBtn')?.click()
    window.setInterval(() => document.querySelector('.skip-video-btn')?.click(), 300)
  })
  await page.evaluate(scroll => {
    window.gameState.scrollOffset.x = scroll.x
    window.gameState.scrollOffset.y = scroll.y
  }, testInfo.fixtureScroll)
  await waitForFrames(page, 5)
}

test.describe('terrain elevation fixture', () => {
  test('[E11250] shows the authored raised and recessed patches on the desktop map at fixed zoom', async({ browser }, testInfo) => {
    testInfo.fixtureScroll = DESKTOP_SCROLL
    const context = await browser.newContext({
      viewport: { width: 1280, height: 844 },
      deviceScaleFactor: 1,
      storageState: 'tests/e2e/headlessMutedStorageState.json'
    })
    const page = await context.newPage()
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    try {
      await openFixtureGame(page, testInfo)
      const diagnostics = await readFixtureDiagnostics(page)
      expect(diagnostics).not.toBeNull()
      expect(diagnostics.enabled).toBe(true)
      expect(diagnostics.queryParam).toBe('terrainElevationTest')
      expect(diagnostics.patchIds).toEqual([
        'fixture-ridge-meadow',
        'fixture-bowl-road',
        'fixture-shelf-rocks',
        'fixture-hollow-roads',
        'fixture-yard-rise'
      ])
      expect(diagnostics.baked).toBeGreaterThan(0)
      expect(diagnostics.drawn).toBeGreaterThan(0)
      expect(diagnostics.skipped).toBe(0)
      expect(diagnostics.rects.some(rect => rect.drawn)).toBe(true)
      await page.screenshot({ path: testInfo.outputPath('elevation-fixture-desktop.png') })
      expect(errors).toEqual([])
    } finally {
      await context.close()
    }
  })

  test('[E11251] shows the road-crossing bowl at phone width', async({ browser }, testInfo) => {
    testInfo.fixtureScroll = PHONE_SCROLL
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
      storageState: 'tests/e2e/headlessMutedStorageState.json'
    })
    const page = await context.newPage()
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    try {
      await openFixtureGame(page, testInfo)
      const diagnostics = await readFixtureDiagnostics(page)
      expect(diagnostics).not.toBeNull()
      expect(diagnostics.enabled).toBe(true)
      const bowl = diagnostics.rects.find(rect => rect.id === 'fixture-bowl-road')
      expect(bowl).toBeTruthy()
      expect(bowl.drawn).toBe(true)
      // The bowl footprint must intersect the visible phone viewport.
      expect(bowl.x + bowl.width).toBeGreaterThan(0)
      expect(bowl.x).toBeLessThan(390)
      expect(bowl.y + bowl.height).toBeGreaterThan(0)
      expect(bowl.y).toBeLessThan(844)
      await page.screenshot({ path: testInfo.outputPath('elevation-fixture-phone.png') })
      expect(errors).toEqual([])
    } finally {
      await context.close()
    }
  })

  test('[E11252] keeps the overlay world-anchored while panning across chunk boundaries', async({ browser }, testInfo) => {
    testInfo.fixtureScroll = DESKTOP_SCROLL
    const context = await browser.newContext({
      viewport: { width: 1280, height: 844 },
      deviceScaleFactor: 1,
      storageState: 'tests/e2e/headlessMutedStorageState.json'
    })
    const page = await context.newPage()
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    try {
      await openFixtureGame(page, testInfo)
      const before = await readFixtureDiagnostics(page)
      expect(before.drawn).toBeGreaterThan(0)
      await page.screenshot({ path: testInfo.outputPath('elevation-fixture-pan-before.png') })
      // Pan right and up across the 512 px chunk boundaries through the patch
      // area, staying inside the legal map scroll range.
      const delta = { x: 200, y: -100 }
      await page.evaluate(move => {
        window.gameState.scrollOffset.x += move.x
        window.gameState.scrollOffset.y += move.y
      }, delta)
      await waitForFrames(page, 5)
      const after = await readFixtureDiagnostics(page)
      expect(after).not.toBeNull()
      // World-anchored overlays shift by exactly the camera delta, never stay
      // fixed to the screen.
      for (let index = 0; index < before.rects.length; index++) {
        const beforeRect = before.rects[index]
        const afterRect = after.rects[index]
        expect(afterRect.id).toBe(beforeRect.id)
        expect(afterRect.x).toBeCloseTo(beforeRect.x - delta.x, 3)
        expect(afterRect.y).toBeCloseTo(beforeRect.y - delta.y, 3)
        expect(afterRect.width).toBe(beforeRect.width)
        expect(afterRect.height).toBe(beforeRect.height)
      }
      await page.screenshot({ path: testInfo.outputPath('elevation-fixture-pan-after.png') })
      expect(errors).toEqual([])
    } finally {
      await context.close()
    }
  })

  test('[E11253] culls every patch when the camera leaves the fixture area', async({ browser }, testInfo) => {
    testInfo.fixtureScroll = { x: 0, y: 0 }
    const context = await browser.newContext({
      viewport: { width: 1280, height: 844 },
      deviceScaleFactor: 1,
      storageState: 'tests/e2e/headlessMutedStorageState.json'
    })
    const page = await context.newPage()
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    try {
      await openFixtureGame(page, testInfo)
      const diagnostics = await readFixtureDiagnostics(page)
      expect(diagnostics).not.toBeNull()
      expect(diagnostics.drawn).toBe(0)
      expect(diagnostics.culled).toBe(diagnostics.patchIds.length)
      expect(diagnostics.rects.every(rect => !rect.drawn)).toBe(true)
      expect(errors).toEqual([])
    } finally {
      await context.close()
    }
  })

  test('[E11254] stays inert without the opt-in query parameter', async({ browser }, testInfo) => {
    test.setTimeout(120000)
    const context = await browser.newContext({
      viewport: { width: 1280, height: 844 },
      deviceScaleFactor: 1,
      storageState: 'tests/e2e/headlessMutedStorageState.json'
    })
    const page = await context.newPage()
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    try {
      await page.addInitScript(() => {
        localStorage.setItem('rts_tutorial_settings', JSON.stringify({ showTutorial: false, speechEnabled: false }))
        localStorage.setItem('rts_tutorial_progress', JSON.stringify({ completed: true, stepIndex: 0 }))
      })
      await page.goto('/?seed=212&size=64&players=2')
      await page.waitForFunction(() => window.gameState?.gameStarted)
      await page.locator('#loadingScreen').waitFor({ state: 'hidden', timeout: 60000 })
      await waitForFrames(page, 5)
      expect(await page.evaluate(() => window.terrainElevationFixture)).toBeUndefined()
      await page.evaluate(scroll => {
        window.gameState.scrollOffset.x = scroll.x
        window.gameState.scrollOffset.y = scroll.y
      }, DESKTOP_SCROLL)
      await waitForFrames(page, 5)
      await page.screenshot({ path: testInfo.outputPath('elevation-fixture-disabled.png') })
      expect(errors).toEqual([])
    } finally {
      await context.close()
    }
  })
})
