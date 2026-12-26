import { expect, test } from '@playwright/test'

async function verifyRegistrations(browser, info, mobile) {
  const density = mobile ? 3 : 2
  const context = await browser.newContext({ viewport: { width: mobile ? 390 : 1280, height: 844 }, deviceScaleFactor: density, isMobile: mobile, hasTouch: mobile })
  const page = await context.newPage()
  try {
    await page.route('**/building-registration-fixture', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><canvas></canvas>' }))
    await page.goto('/building-registration-fixture')
    const result = await page.evaluate(async({ density, mobile }) => {
      const { getGameRenderer } = await import('/src/rendering.js')
      const { buildingData } = await import('/src/data/buildingData.js')
      const { buildingPerspective, projectBuildingSourcePoint } = await import('/src/rendering/buildingPerspective.js')
      const { getProjectedBuildingSmokeSpots } = await import('/src/rendering/buildingSmokeProjection.js')
      const { clipOutsideFactoryBody } = await import('/src/rendering/factoryExitRenderer.js')
      const { getHospitalLandingCenter } = await import('/src/utils/hospitalLandingUtils.js')
      const { getHelipadLandingCenter } = await import('/src/utils/helipadUtils.js')
      const { gameState } = await import('/src/gameState.js')
      const renderer = getGameRenderer().buildingRenderer
      const types = ['powerPlant', 'oreRefinery', 'fireDepartment', 'hospital', 'helipad', 'vehicleFactory', 'planeFactory']
      const entries = (await (await fetch('/images/prepared/sprite-manifest.json')).json()).entries
      const sprites = new Map(), raw = new Map()
      await Promise.all(entries.filter(e => types.includes(e.id.split(':')[1]) && e.id.endsWith(':base')).map(async e => {
        const image = new Image(), source = new Image()
        image.src = e.variants[density - 1].path
        source.src = e.source
        await Promise.all([image.decode(), source.decode()])
        sprites.set(e.id, { ...e, image })
        raw.set(e.id.split(':')[1], source)
      }))
      renderer.setPreparedSpriteRegistry(sprites)
      gameState.shadowOfWarEnabled = false
      const canvas = document.querySelector('canvas'), panel = 176, row = 182, cols = mobile ? 2 : 4
      const width = panel * cols, height = row * Math.ceil(types.length / cols)
      canvas.width = width * density
      canvas.height = height * density
      canvas.style.width = `${width}px`
      canvas.style.height = `${height}px`
      const ctx = canvas.getContext('2d', { willReadFrequently: true })
      const reference = document.createElement('canvas')
      reference.width = canvas.width
      reference.height = canvas.height
      const ref = reference.getContext('2d', { willReadFrequently: true })
      const background = '#7a8248'
      for (const draw of [ctx, ref]) {
        draw.setTransform(density, 0, 0, density, 0, 0)
        draw.fillStyle = background
        draw.fillRect(0, 0, width, height)
      }
      const compare = (x, y) => {
        const size = 5 * density
        const args = [Math.round(x * density - size / 2), Math.round(y * density - size / 2), size, size]
        const a = ctx.getImageData(...args).data, b = ref.getImageData(...args).data
        return a.reduce((sum, value, i) => sum + Math.abs(value - b[i]), 0) / a.length
      }
      const color = (x, y) => Array.from(ctx.getImageData(Math.round(x * density), Math.round(y * density), 1, 1).data)
      const marks = [], checks = [], padChecks = [], maskChecks = []
      const mark = (x, y, tone = '#ff9944') => {
        ctx.strokeStyle = tone
        ctx.lineWidth = 1.5
        ctx.beginPath()
        ctx.arc(x, y, 4, 0, Math.PI * 2)
        ctx.stroke()
      }
      types.forEach((type, i) => {
        const data = buildingData[type], art = buildingPerspective[type]
        const w = data.width * 32, h = data.height * 32
        const panelX = (i % cols) * panel, panelY = Math.floor(i / cols) * row
        const x = panelX + panel / 2 - w / 2, y = panelY + 68
        const b = { x: 4, y: 4, width: data.width, height: data.height, type, owner: 'player1', health: 100, maxHealth: 100, constructionFinished: true }
        const scroll = { x: 128 - x, y: 128 - y }
        ctx.fillStyle = '#101510'
        ctx.fillText(type, panelX + 6, panelY + 12)
        renderer.beginOverhangs()
        renderer.renderBases(ctx, [b], [], scroll)
        renderer.renderOverhangs(ctx)
        ref.drawImage(raw.get(type), x + w * art.x, y + h / 2 + w * art.y, art.width * w, art.height * w)
        if (data.smokeSpots.length) {
          const projected = getProjectedBuildingSmokeSpots(b, data)
          projected.forEach(({ scaledX, scaledY }) => {
            checks.push(compare(x + scaledX, y + scaledY))
            marks.push([x + scaledX, y + scaledY])
          })
        }
        if (type === 'hospital' || type === 'helipad') {
          const p = type === 'hospital' ? getHospitalLandingCenter(b) : getHelipadLandingCenter(b)
          const [sx, sy] = art.anchor
          const point = projectBuildingSourcePoint(type, w, h, sx, sy)
          const px = p.x - scroll.x, py = p.y - scroll.y
          padChecks.push([Math.abs(px - x - point.x), Math.abs(py - y - point.y), compare(px, py)])
          marks.push([px, py, '#79e7ff'])
        }
        if (type === 'vehicleFactory' || type === 'planeFactory') {
          const hangar = type === 'planeFactory'
          const wall = projectBuildingSourcePoint(type, w, h, ...(hangar ? [110, 80] : [140, 80]))
          const gate = projectBuildingSourcePoint(type, w, h, ...(hangar ? [56.5, 107.5] : [78.5, 115]))
          const wallBefore = color(x + wall.x, y + wall.y)
          ctx.save()
          clipOutsideFactoryBody(ctx, { factoryExit: { factoryX: 4, factoryY: 4, planeFactory: hangar } }, scroll)
          ctx.fillStyle = '#00ff00'
          for (const p of [wall, gate]) ctx.fillRect(x + p.x - 3, y + p.y - 3, 6, 6)
          ctx.restore()
          maskChecks.push({ wallBefore, wallAfter: color(x + wall.x, y + wall.y), gate: color(x + gate.x, y + gate.y) })
          marks.push([x + wall.x, y + wall.y, '#ff4444'])
        }
        ctx.strokeStyle = '#d8e6d3'
        ctx.lineWidth = 0.8
        ctx.strokeRect(x, y, w, h)
      })
      for (const m of marks) mark(...m)
      return { checks, padChecks, maskChecks }
    }, { density, mobile })
    await page.locator('canvas').screenshot({ path: info.outputPath('registered-building-facades.png') })
    expect(result.checks).toHaveLength(5)
    for (const error of result.checks) expect(error).toBeLessThan(35)
    expect(result.padChecks).toHaveLength(2)
    for (const [dx, dy, error] of result.padChecks) {
      expect(dx).toBeLessThan(0.001)
      expect(dy).toBeLessThan(0.001)
      expect(error).toBeLessThan(35)
    }
    expect(result.maskChecks).toHaveLength(2)
    for (const mask of result.maskChecks) {
      expect(mask.wallAfter).toEqual(mask.wallBefore)
      expect(mask.gate).toEqual([0, 255, 0, 255])
    }
  } finally { await context.close() }
}

test('[E14991] preserves calibrated smoke, pad and decorative aperture registration on desktop', async({ browser }, info) => {
  await verifyRegistrations(browser, info, false)
})

test('[E14992] preserves calibrated smoke, pad and decorative aperture registration on a DPR3 phone', async({ browser }, info) => {
  await verifyRegistrations(browser, info, true)
})
