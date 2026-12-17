// FEAT-366f99f2b5ce4ea1835dddf38daba3cf
// Deterministic visual regression fixture using game emitters and draw passes.
import { chromium } from 'playwright'
import process from 'node:process'
import console from 'node:console'

const browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] })
try {
  const page = await browser.newPage({ viewport: { width: 1104, height: 980 } })
  await page.route('**/wake-review.html', route => route.fulfill({
    contentType: 'text/html', body: '<body style="margin:8px;background:#101922;display:grid;grid-template-columns:repeat(3,352px);gap:12px;color:white;font:16px/32px system-ui"></body>'
  }))
  await page.goto((process.env.PERF_BASE_URL || 'http://localhost:5173') + '/wake-review.html')
  const results = await page.evaluate(async() => {
    const { addShipWake } = await import('/src/utils/navalUtils.js')
    const { EffectsRenderer } = await import('/src/rendering/effectsRenderer.js')
    const { restoreBridges } = await import('/src/game/bridgeRoads.js')
    const { prepareBridges, renderBridges, clipShip } = await import('/src/rendering/bridgeRenderer.js')
    const { preloadDestroyerImage, renderDestroyerWithImage } = await import('/src/rendering/destroyerImageRenderer.js')
    const { getConfigValue, setConfigValue } = await import('/src/configRegistry.js')
    const { loadGraphicsSettingsFromIndexedDb } = await import('/src/config.js')
    await new Promise((resolve, reject) => preloadDestroyerImage(ok => ok ? resolve() : reject(new Error('Missing hull'))))
    const renderer = new EffectsRenderer()
    const setting = 'bridgePillarWaves'
    const scroll = { x: 16, y: 16 }
    const check = (condition, label) => { if (!condition) throw new Error(label) }
    check(getConfigValue(setting), 'Waves default off')
    const results = []
    async function panel(label, x, y, direction, mode, crossing, time = 2400) {
      const holder = document.createElement('div')
      holder.textContent = label
      const canvas = document.createElement('canvas')
      canvas.width = 352
      canvas.height = 280
      canvas.style.display = 'block'
      holder.append(canvas)
      document.body.append(holder)
      const ctx = canvas.getContext('2d', { willReadFrequently: true })
      const grid = Array.from({ length: 11 }, () => Array.from({ length: 13 }, () => ({ type: 'water' })))
      const vertical = crossing === 'vertical'
      const broken = crossing === 'broken'
      const sx = vertical ? 5 : 3
      const sy = vertical ? 2 : 4
      const w = vertical ? 2 : 6
      const h = vertical ? 6 : 2
      if (crossing) {
        if (!broken) for (let j = sy; j < sy + h; j++) for (let i = sx; i < sx + w; i++) grid[j][i].type = 'street'
        restoreBridges(grid, [{ x: sx, y: sy, vertical, length: 6, health: broken ? 0 : 300 }])
        await prepareBridges(grid, 1)
      }
      const state = { simulationTime: time, shipWakes: [] }
      const ship = { id: 1, type: 'destroyer', isNaval: true, isRotating: mode === 'turn',
        direction, movement: { isMoving: true, currentSpeed: 1 } }
      if (mode !== 'pier') {
        for (let age = 1080; age >= 0; age -= 90) {
          const distance = ship.isRotating ? 0 : age * .056
          ship.x = x - distance * Math.cos(direction)
          ship.y = y - distance * Math.sin(direction)
          addShipWake(ship, state, time - age)
        }
        if (mode === 'fade') state.simulationTime += 480
      }
      const draw = () => renderer.renderShipWakes(ctx, state, scroll, grid)
      const pixels = (x, y, w, h) => ctx.getImageData(x, y, w, h).data.filter((v, i) => i % 4 === 3 && v).length
      if (crossing && !broken && mode !== 'pier') {
        renderer.renderShipWakes(ctx, state, scroll, [])
        check(pixels(sx * 32 - 16, sy * 32 - 16, w * 32, h * 32) > 0, 'Fixture misses deck')
        ctx.clearRect(0, 0, 352, 280)
      }
      draw()
      const count = pixels(0, 0, 352, 280)
      check((count > 0) === (crossing !== 'off'), label + ' visibility')
      if (crossing) {
        const overDeck = pixels(sx * 32 - 16, sy * 32 - 16, w * 32, h * 32)
        check(broken ? overDeck > 0 : overDeck === 0, label + ' occlusion')
      }
      results.push([label, count])
      const sea = ctx.createLinearGradient(0, 0, 240, 280)
      sea.addColorStop(0, '#125771')
      sea.addColorStop(1, '#208b98')
      ctx.fillStyle = sea
      ctx.fillRect(0, 0, 352, 280)
      renderBridges(ctx, grid, scroll, 0, 0, 13, 11)
      draw()
      if (mode !== 'pier') {
        const clipped = clipShip(ctx, grid, ship, scroll)
        check(renderDestroyerWithImage(ctx, ship, x, y), 'Hull failed')
        if (clipped) ctx.restore()
        state.simulationTime += 1500
        draw()
        check(!state.shipWakes.length, 'Expired foam')
      }
    }
    await panel('01   Bow and stern', 211, 140, 0, 'move')
    await panel('02   Turning', 176, 140, .8, 'turn')
    await panel('03   Coasting to a stop', 194, 125, -.48, 'fade')
    await panel('04   Under the deck', 176, 110, Math.PI / 2, 'move', 'intact')
    await panel('05   Leaving a vertical span', 246, 144, 0, 'move', 'vertical')
    await panel('06   Collapsed opening', 176, 196, Math.PI / 2, 'move', 'broken')
    await panel('07   Pillars · early', 0, 0, 0, 'pier', 'intact')
    await panel('08   Pillars · later', 0, 0, 0, 'pier', 'intact', 2880)
    check(results[6][1] !== results[7][1], 'Stationary pillar waves')
    setConfigValue(setting, false)
    loadGraphicsSettingsFromIndexedDb('{}')
    check(getConfigValue(setting), 'Legacy settings must enable ripples')
    loadGraphicsSettingsFromIndexedDb()
    check(!getConfigValue(setting), 'Preference not saved')
    await panel('09   Pillars · disabled', 0, 0, 0, 'pier', 'off')
    setConfigValue(setting, true)
    return results
  })
  console.log(results)
  await page.screenshot({ path: process.argv[2] || '/tmp/ship-waves.png', fullPage: true })
} finally {
  await browser.close()
}
