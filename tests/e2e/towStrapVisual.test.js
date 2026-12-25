import { expect, test } from '@playwright/test'

async function checkTowStrap(page, testInfo, viewport) {
  await page.setViewportSize(viewport)
  await page.route(/\.(?:mp3|wav|ogg)(?:\?|$)/i, route => route.abort())
  await page.goto('/?seed=11&tutorial=0')
  await page.waitForFunction(() => window.gameInstance?.renderer?.unitRenderer)
  await expect(page.locator('#loadingScreen')).toBeHidden({ timeout: 30000 })
  const result = await page.evaluate(async() => {
    const renderer = window.gameInstance.renderer.unitRenderer
    const { updateWreckPositionFromTank } = await import('/src/game/unitWreckManager.js')
    const state = { x: 61, y: 8, direction: 0, towedWreck: { unitType: 'tankerTruck' } }
    updateWreckPositionFromTank(state.towedWreck, state, null)
    const actualGap = Math.hypot(state.x - state.towedWreck.x, state.y - state.towedWreck.y)
    const canvas = document.createElement('canvas')
    canvas.width = 320
    canvas.height = 144
    canvas.style.width = '320px'
    canvas.style.maxWidth = '100%'
    canvas.id = 'tow-strap-fixture'
    canvas.style.position = 'fixed'
    canvas.style.top = '12px'
    canvas.style.left = '12px'
    canvas.style.zIndex = '999999'
    document.body.append(canvas)
    const ctx = canvas.getContext('2d')
    ctx.scale(3, 3)
    ctx.fillStyle = '#98a189'
    ctx.fillRect(0, 0, 320 / 3, 48)
    const draw = async(src, x, y) => {
      const image = new Image()
      image.src = src
      await image.decode()
      ctx.save()
      ctx.translate(x, y)
      ctx.rotate(-Math.PI / 2)
      ctx.drawImage(image, -16, -16, 32, 32)
      ctx.restore()
    }
    await draw('/images/map/units/tanker_truck.webp', state.towedWreck.x + 16, 24)
    await draw('/images/map/units/recovery_tank.webp', 77, 24)
    const before = JSON.stringify(state)
    renderer.renderTowCable(ctx, state, { x: 0, y: 0 })
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data
    let webbing = 0
    for (let i = 0; i < data.length; i += 4) {
      if (data[i] === 107 && data[i + 1] === 99 && data[i + 2] === 83) webbing++
    }
    const previous = Array.from(data)
    renderer.renderTowCable(ctx, { x: 61, y: 8, towedWreck: { x: 60, y: 8 } }, { x: 0, y: 0 })
    const after = ctx.getImageData(0, 0, canvas.width, canvas.height).data
    return { actualGap, webbing, preserved: before === JSON.stringify(state), noCoincidentPaint: previous.every((p, i) => p === after[i]) }
  })
  expect(result.actualGap).toBeCloseTo(25.6)
  expect(result.webbing).toBeGreaterThan(5)
  expect(result.preserved).toBe(true)
  expect(result.noCoincidentPaint).toBe(true)
  await page.locator('#tow-strap-fixture').screenshot({ path: testInfo.outputPath('tow-actual-spacing.png') })
}

test('[E10023] selected flexible strap draws between recovery and tanker at desktop size', async({ page }, testInfo) => {
  await checkTowStrap(page, testInfo, { width: 900, height: 600 })
})
test('[E10024] selected flexible strap draws between recovery and tanker at phone size', async({ page }, testInfo) => {
  await checkTowStrap(page, testInfo, { width: 390, height: 844 })
})
