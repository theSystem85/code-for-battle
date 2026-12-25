// Visual browser fixture for the decorative jet contrails.
// TODO: FEAT-9477cb920f3d4ce88a415cbda99849ca
// Silent mock data only: synthetic jet poses are fed into the presentation
// history and rendered onto an offscreen canvas. No real flight, targeting,
// weapons, damage or gameplay state is involved, and no save fixture is
// needed because the visuals are fully synthesized.

import { Buffer } from 'node:buffer'
import { writeFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'

const VIEW_WIDTH = 1024
const VIEW_HEIGHT = 360

async function bootGame(page) {
  await page.goto('/?seed=9&size=40')
  await page.waitForFunction(() => window.gameState?.mapGrid?.length > 0, null, { timeout: 90000 })
  await page.evaluate(() => { window.gameState.gamePaused = true })
  await expect(page.locator('#loadingScreen')).toBeHidden({ timeout: 90000 })
}

test.describe('Aircraft contrail trails', () => {
  /** @type {string[]} */
  let consoleErrors = []

  test.beforeEach(async({ page }) => {
    consoleErrors = []
    page.on('console', msg => {
      if (msg.type() === 'error') consoleErrors.push(`${msg.text()} (${msg.location().url})`)
    })
    page.on('pageerror', error => {
      consoleErrors.push(`Page error: ${error.message}`)
    })
    await page.route(/\.(?:mp3|ogg|wav)(?:\?|$)/i, route => route.abort())
    await page.route('**/api/presence', route => route.fulfill({ json: { playing: 0, onlineMultiplayer: 0 } }))
  })

  test('[E10010] renders smoothly fading trails behind synthetic jet poses with bounds and culling', async({ page }, testInfo) => {
    test.setTimeout(120000)
    await bootGame(page)

    const result = await page.evaluate(async view => {
      const {
        resetContrailTrailsForTests,
        setContrailTrailLengthTiles,
        setContrailTrailsEnabled,
        updateContrailTrails: updateOwnedContrailTrails,
        renderContrailTrails,
        contrailTrails,
        getContrailMaxPoints
      } = await import('/src/rendering/contrailTrails.js')

      const canvas = document.createElement('canvas')
      canvas.width = view.width
      canvas.height = view.height
      const ctx = canvas.getContext('2d')

      const updateContrailTrails = (poses, now) => updateOwnedContrailTrails(poses, now, 'player1')

      // Synthetic silent mock jet: presentation input only, never a game unit.
      const makeJet = () => ({
        id: 'synthetic-contrail-jet',
        owner: 'player1',
        type: 'f22Raptor',
        x: 100,
        y: 160,
        altitude: 96,
        flightState: 'airborne',
        health: 80,
        direction: 0
      })

      const flyAndRender = (lengthTiles, steps, now0) => {
        // Isolate each run: reset history and settings, then apply the length.
        resetContrailTrailsForTests()
        setContrailTrailLengthTiles(lengthTiles)
        const jet = makeJet()
        updateContrailTrails([jet], now0)
        for (let step = 1; step <= steps; step++) {
          jet.x += 16
          updateContrailTrails([jet], now0 + step * 100)
        }
        ctx.clearRect(0, 0, view.width, view.height)
        renderContrailTrails(ctx, { x: 0, y: 0 }, view.width, view.height, now0 + steps * 100)
        return { pixels: ctx.getImageData(0, 0, view.width, view.height), jetX: jet.x + 16, points: contrailTrails.get('synthetic-contrail-jet')?.count || 0 }
      }

      const profile = pixels => {
        let minX = Infinity
        let maxX = -Infinity
        let visible = 0
        const alphas = new Set()
        for (let y = 0; y < view.height; y++) {
          for (let x = 0; x < view.width; x++) {
            const alpha = pixels.data[(y * view.width + x) * 4 + 3]
            if (alpha > 8) {
              visible++
              alphas.add(alpha)
              if (x < minX) minX = x
              if (x > maxX) maxX = x
            }
          }
        }
        return { visible, minX, maxX, extent: maxX - minX, shades: alphas.size }
      }

      const bandAlpha = (pixels, xCenter) => {
        xCenter = Math.round(xCenter)
        // Average alpha across a vertical band around the flight line.
        let total = 0
        let count = 0
        for (let x = Math.max(0, xCenter - 15); x <= Math.min(view.width - 1, xCenter + 15); x++) {
          for (let y = 0; y < view.height; y++) {
            total += pixels.data[(y * view.width + x) * 4 + 3]
            count++
          }
        }
        return count ? total / count : 0
      }

      resetContrailTrailsForTests()
      const shortRun = flyAndRender(4, 40, 1000)
      const longRun = flyAndRender(16, 40, 1000)

      // Culling: the same trail scrolled far outside the viewport draws nothing.
      const culledCanvas = document.createElement('canvas')
      culledCanvas.width = view.width
      culledCanvas.height = view.height
      const culledCtx = culledCanvas.getContext('2d')
      resetContrailTrailsForTests()
      setContrailTrailLengthTiles(16)
      const culledJet = makeJet()
      updateContrailTrails([culledJet], 1000)
      for (let step = 1; step <= 40; step++) {
        culledJet.x += 16
        updateContrailTrails([culledJet], 1000 + step * 100)
      }
      renderContrailTrails(culledCtx, { x: 5000, y: 5000 }, view.width, view.height, 5000)
      const culledPixels = culledCtx.getImageData(0, 0, view.width, view.height)
      let culledVisible = 0
      for (let i = 3; i < culledPixels.data.length; i += 4) if (culledPixels.data[i] > 8) culledVisible++

      // Disabled: history is cleared and nothing renders.
      setContrailTrailsEnabled(false)
      const disabledCanvas = document.createElement('canvas')
      disabledCanvas.width = view.width
      disabledCanvas.height = view.height
      const disabledCtx = disabledCanvas.getContext('2d')
      renderContrailTrails(disabledCtx, { x: 0, y: 0 }, view.width, view.height, 5000)
      const disabledPixels = disabledCtx.getImageData(0, 0, view.width, view.height)
      let disabledVisible = 0
      for (let i = 3; i < disabledPixels.data.length; i += 4) if (disabledPixels.data[i] > 8) disabledVisible++
      const disabledHistory = contrailTrails.size
      setContrailTrailsEnabled(true)

      // Fresh enabled render for the review attachment and the fade profile.
      resetContrailTrailsForTests()
      setContrailTrailLengthTiles(16)
      const fadeRun = flyAndRender(16, 40, 1000)
      const fadeProfile = profile(fadeRun.pixels)
      const nearJet = bandAlpha(fadeRun.pixels, fadeProfile.maxX - fadeProfile.extent * 0.15)
      const middle = bandAlpha(fadeRun.pixels, fadeProfile.minX + fadeProfile.extent / 2)
      const tail = bandAlpha(fadeRun.pixels, fadeProfile.minX + fadeProfile.extent * 0.15)

      // Evidence combines the two actual Canvas samples on a neutral backdrop
      // with the existing unchanged map sprite (no live flight or generated art).
      const preview = document.createElement('canvas')
      preview.width = view.width
      preview.height = view.height
      const previewCtx = preview.getContext('2d')
      const sprite = new Image()
      sprite.src = '/images/map/units/f22_raptor_map.webp'
      await sprite.decode()
      for (const [run, offset, label] of [[shortRun, -60, '4 tiles'], [longRun, 90, '16 tiles']]) {
        const source = document.createElement('canvas')
        source.width = view.width
        source.height = view.height
        source.getContext('2d').putImageData(run.pixels, 0, 0)
        previewCtx.drawImage(source, 0, offset)
        previewCtx.save()
        previewCtx.translate(run.jetX, 160 + 16 - 96 * 0.4 + offset)
        previewCtx.rotate(Math.PI / 2)
        previewCtx.drawImage(sprite, -32, -32, 64, 64)
        previewCtx.restore()
        previewCtx.fillStyle = '#d9e7ef'
        previewCtx.font = '18px system-ui'
        previewCtx.fillText(label, 30, 75 + offset)
      }
      previewCtx.globalCompositeOperation = 'destination-over'
      previewCtx.fillStyle = '#283b49'
      previewCtx.fillRect(0, 0, view.width, view.height)

      return {
        short: { ...profile(shortRun.pixels), maxPoints: getContrailMaxPoints({ enabled: true, lengthTiles: 4 }), points: shortRun.points },
        long: { ...profile(longRun.pixels), maxPoints: getContrailMaxPoints({ enabled: true, lengthTiles: 16 }), points: longRun.points },
        culledVisible,
        disabledVisible,
        disabledHistory,
        fade: { nearJet, middle, tail, shades: fadeProfile.shades },
        image: preview.toDataURL('image/png')
      }
    }, { width: VIEW_WIDTH, height: VIEW_HEIGHT })

    const previewPath = testInfo.outputPath('decorative-contrail-comparison.png')
    await writeFile(previewPath, Buffer.from(result.image.split(',')[1], 'base64'))
    await testInfo.attach('contrail-trails-enabled', { path: previewPath, contentType: 'image/png' })

    // A visible, bounded trail follows the synthetic flight path.
    expect(result.short.visible).toBeGreaterThan(120)
    expect(result.short.points).toBeLessThanOrEqual(result.short.maxPoints)
    expect(result.long.points).toBeLessThanOrEqual(result.long.maxPoints)
    // The configured lengths are visibly distinct without extra allocation.
    expect(result.long.extent).toBeGreaterThan(result.short.extent + 150)
    // Smooth fade: brightness decreases from the jet towards the tail with
    // many intermediate shades (no hard pop-out).
    expect(result.fade.nearJet).toBeGreaterThan(result.fade.middle)
    expect(result.fade.middle).toBeGreaterThan(result.fade.tail)
    expect(result.fade.shades).toBeGreaterThan(6)
    // Bounds and culling: offscreen trails render nothing, disabled renders nothing.
    expect(result.culledVisible).toBe(0)
    expect(result.disabledVisible).toBe(0)
    expect(result.disabledHistory).toBe(0)
    expect(consoleErrors).toEqual([])
  })

  test('[E10011] settings toggle and length persist across reload and remove the effect when off', async({ page }) => {
    test.setTimeout(120000)
    await bootGame(page)

    await page.evaluate(async() => {
      const { openSettingsModal } = await import('/src/ui/settingsModal.js')
      const { setContrailTrailsEnabled, setContrailTrailLengthTiles } = await import('/src/rendering/contrailTrails.js')
      setContrailTrailsEnabled(true)
      setContrailTrailLengthTiles(8)
      openSettingsModal('graphics')
    })

    const toggle = page.locator('#settingsContrailTrailsToggle')
    const lengthRange = page.locator('#settingsContrailTrailLengthRange')
    const lengthValue = page.locator('#settingsContrailTrailLengthValue')
    await expect(toggle).toBeChecked()
    await expect(lengthRange).toHaveValue('8')
    await expect(lengthRange).toBeEnabled()
    await expect(lengthValue).toHaveText('8 tiles')

    // Disabling through the real control clears the effect and persists.
    await toggle.uncheck()
    let state = await page.evaluate(async() => {
      const { contrailTrailSettings } = await import('/src/rendering/contrailTrails.js')
      const { getStoredItem } = await import('/src/storage/indexedDbStorage.js')
      return { enabled: contrailTrailSettings.enabled, storedEnabled: await getStoredItem('rts_contrail_trails_enabled') }
    })
    expect(state).toEqual({ enabled: false, storedEnabled: 'false' })
    await expect(lengthRange).toBeDisabled()

    // Re-enable and set a distinctive length through the real slider control.
    await toggle.check()
    await page.evaluate(() => {
      const range = document.getElementById('settingsContrailTrailLengthRange')
      range.value = '17'
      range.dispatchEvent(new Event('input', { bubbles: true }))
    })
    state = await page.evaluate(async() => {
      const { contrailTrailSettings } = await import('/src/rendering/contrailTrails.js')
      const { getStoredItem } = await import('/src/storage/indexedDbStorage.js')
      return { lengthTiles: contrailTrailSettings.lengthTiles, storedLength: await getStoredItem('rts_contrail_trail_length_tiles') }
    })
    expect(state).toEqual({ lengthTiles: 17, storedLength: '17' })
    await expect(lengthValue).toHaveText('17 tiles')

    await page.evaluate(async() => {
      const { closeSettingsModal } = await import('/src/ui/settingsModal.js')
      closeSettingsModal()
    })

    // After a reload the startup load restores both persisted preferences.
    await page.reload()
    await page.waitForFunction(() => window.gameState?.mapGrid?.length > 0, null, { timeout: 90000 })
    await expect(page.locator('#loadingScreen')).toBeHidden({ timeout: 90000 })
    const restored = await page.evaluate(async() => {
      const { contrailTrailSettings } = await import('/src/rendering/contrailTrails.js')
      return { ...contrailTrailSettings }
    })
    expect(restored).toEqual({ enabled: true, lengthTiles: 17 })

    await page.evaluate(async() => {
      const { openSettingsModal } = await import('/src/ui/settingsModal.js')
      openSettingsModal('graphics')
    })
    await expect(toggle).toBeChecked()
    await expect(lengthRange).toHaveValue('17')
    await expect(lengthValue).toHaveText('17 tiles')
    expect(consoleErrors).toEqual([])
  })
})

test('[E10012] bounded decorative Canvas sample compares enabled and disabled costs without simulation', async({ page }) => {
  await page.route(/\.(?:mp3|ogg|wav)(?:\?|$)/i, route => route.abort())
  await page.route('**/api/presence', route => route.fulfill({ json: { playing: 0, onlineMultiplayer: 0 } }))
  await bootGame(page)
  const sample = await page.evaluate(async() => {
    const { resetContrailTrailsForTests, setContrailTrailsEnabled, setContrailTrailLengthTiles, updateContrailTrails, renderContrailTrails, contrailTrails } = await import('/src/rendering/contrailTrails.js')
    const canvas = document.createElement('canvas')
    canvas.width = 640
    canvas.height = 360
    const ctx = canvas.getContext('2d')
    const owner = 'player1'
    const poses = Array.from({ length: 4 }, (_, i) => ({ id: `decorative-${i}`, owner, type: 'f22Raptor', x: 30, y: 50 + i * 75, altitude: 0, flightState: 'airborne' }))
    function prepare(enabled) {
      resetContrailTrailsForTests()
      setContrailTrailsEnabled(enabled)
      setContrailTrailLengthTiles(8)
      for (let frame = 0; frame < 24; frame++) {
        for (const pose of poses) pose.x = 30 + frame * 14
        updateContrailTrails(poses, frame * 60, owner)
      }
    }
    function run(enabled, scroll) {
      prepare(enabled)
      const start = performance.now()
      const offset = { x: 0, y: 0 }
      for (let frame = 0; frame < 24; frame++) {
        offset.x = scroll ? frame * 2 : 0
        ctx.clearRect(0, 0, 640, 360)
        renderContrailTrails(ctx, offset, 640, 360, 1380)
      }
      ctx.getImageData(0, 0, 1, 1)
      return { ms: performance.now() - start, count: contrailTrails.size }
    }
    run(true, false); run(false, false)
    const samples = []
    for (const scroll of [false, true]) {
      for (let i = 0; i < 3; i++) {
        let active, disabled
        if (i % 2) { disabled = run(false, scroll); active = run(true, scroll) }
        else { active = run(true, scroll); disabled = run(false, scroll) }
        samples.push({ scroll, active, disabled })
      }
    }
    resetContrailTrailsForTests()
    return samples
  })
  expect(sample.every(s => s.active.count === 4 && s.disabled.count === 0)).toBe(true)
  console.log('Decorative contrail Canvas timing sample:', JSON.stringify(sample))
})
