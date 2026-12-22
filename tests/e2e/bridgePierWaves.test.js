import { test, expect } from '@playwright/test'
import { waitForLoadingScreenHidden } from './helpers/loadingScreen.js'

test('[E09236] restored wet bridge supports animate their foam and honor the graphics preference', async({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('rts_tutorial_settings', JSON.stringify({ showTutorial: false, speechEnabled: false }))
    localStorage.setItem('rts_tutorial_progress', JSON.stringify({ completed: true, stepIndex: 0 }))
  })
  await page.goto('/?seed=418&size=64&players=2')
  await page.waitForFunction(() => window.gameState?.gameStarted)
  await waitForLoadingScreenHidden(page)
  await page.locator('#releaseNotesBtn').click()
  const scenario = page.locator('#releaseNotesIndexPanel [data-release-scenario="E09236"]').first()
  await expect(scenario).toBeVisible()
  page.once('dialog', dialog => dialog.accept())
  await scenario.click()
  await page.waitForFunction(() => window.gameState?.mapGrid?.length === 120)
  await waitForLoadingScreenHidden(page)
  const result = await page.evaluate(async() => {
    const { bridges, restoreBridges } = await import('/src/game/bridgeRoads.js')
    const { prepareBridges, renderPierWaves } = await import('/src/rendering/bridgeRenderer.js')
    const { setBridgePillarWaves } = await import('/src/config.js')
    const grid = window.gameState.mapGrid
    const span = bridges(grid).find(item => !item.lake)
    if (!span) throw Error('Expected the saved river bridge')
    const scroll = { x: span.x * 32 - 60, y: span.y * 32 - 60 }
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 380
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    const pixels = now => {
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      renderPierWaves(ctx, grid, scroll, canvas.width, canvas.height, now)
      return ctx.getImageData(0, 0, canvas.width, canvas.height).data.filter((value, i) => i % 4 === 3 && value > 0).length
    }
    await prepareBridges(grid, 1)
    setBridgePillarWaves(true)
    const initial = pixels(2400)
    const later = pixels(2880)
    restoreBridges(grid, bridges(grid).map(item => ({ ...item })))
    const restored = pixels(2400)
    setBridgePillarWaves(false)
    const disabled = pixels(2400)
    setBridgePillarWaves(true)
    return { initial, later, restored, disabled }
  })
  expect(result.initial).toBeGreaterThan(0)
  expect(result.later).toBeGreaterThan(0)
  expect(result.later).not.toBe(result.initial)
  expect(result.restored).toBe(result.initial)
  expect(result.disabled).toBe(0)
})
