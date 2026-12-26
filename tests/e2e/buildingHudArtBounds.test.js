import { expect, test } from '@playwright/test'

async function verifyArtworkHud(browser, info, mobile) {
  const density = mobile ? 3 : 2
  const context = await browser.newContext({ viewport: { width: mobile ? 390 : 1280, height: 844 }, deviceScaleFactor: density, isMobile: mobile, hasTouch: mobile })
  const page = await context.newPage()
  try {
    await page.route('**/building-hud-art-fixture', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><canvas></canvas>' }))
    await page.goto('/building-hud-art-fixture')
    const result = await page.evaluate(async({ density, mobile }) => {
      const { getGameRenderer } = await import('/src/rendering.js')
      const { buildingData } = await import('/src/data/buildingData.js')
      const { buildingPerspective } = await import('/src/rendering/buildingPerspective.js')
      const { gameState } = await import('/src/gameState.js')
      const renderer = getGameRenderer().buildingRenderer
      const types = ['powerPlant', 'oreRefinery', 'radarStation', 'helipad', 'rocketLaunchBase', 'vehicleWorkshop', 'hospital', 'civilianReceiverStation']
      const entries = (await (await fetch('/images/prepared/sprite-manifest.json')).json()).entries
      const sprites = new Map()
      await Promise.all(entries.filter(e => types.includes(e.id.split(':')[1])).map(async e => {
        const image = new Image()
        image.src = e.variants[density - 1].path
        await image.decode()
        sprites.set(e.id, { ...e, image })
      }))
      renderer.setPreparedSpriteRegistry(sprites)
      gameState.humanPlayer = 'player1'
      gameState.shadowOfWarEnabled = false
      const canvas = document.querySelector('canvas'), panel = 176, row = 225, cols = mobile ? 2 : 4
      const width = panel * cols, height = row * Math.ceil(types.length / cols)
      canvas.width = width * density
      canvas.height = height * density
      canvas.style.width = `${width}px`
      canvas.style.height = `${height}px`
      const ctx = canvas.getContext('2d')
      ctx.setTransform(density, 0, 0, density, 0, 0)
      ctx.fillStyle = '#777e4e'
      ctx.fillRect(0, 0, width, height)
      const results = []
      const renderImage = renderer.drawBuildingImageNatural.bind(renderer)
      const renderSelection = renderer.renderSelection.bind(renderer)
      const renderHealth = renderer.renderHealthBar.bind(renderer)
      let imageRect, selectionRect, healthRect
      renderer.drawBuildingImageNatural = (context, sprite, x, y, w, h, ...rest) => {
        imageRect = [x, y, w, h]
        return renderImage(context, sprite, x, y, w, h, ...rest)
      }
      renderer.renderSelection = (context, building, x, y, w, h) => {
        selectionRect = [x, y, w, h]
        return renderSelection(context, building, x, y, w, h)
      }
      renderer.renderHealthBar = (context, building, x, y, w) => {
        healthRect = [x, y, w]
        return renderHealth(context, building, x, y, w)
      }
      types.forEach((type, i) => {
        const data = buildingData[type]
        const w = data.width * 32, h = data.height * 32
        const panelX = (i % cols) * panel, panelY = Math.floor(i / cols) * row
        const x = panelX + panel / 2 - w / 2, y = panelY + 105
        const building = { x: 4, y: 4, width: data.width, height: data.height, type, owner: 'player1', health: i % 2 ? 10 : 80, maxHealth: 100, selected: true, constructionFinished: true, maxFuel: 100, fuel: 60, maxAmmo: 100, ammo: 50 }
        const before = JSON.stringify([building.x, building.y, building.width, building.height, building.health, building.owner])
        const scroll = { x: 128 - x, y: 128 - y }
        ctx.strokeStyle = '#a4b181'
        ctx.lineWidth = 0.8
        ctx.strokeRect(x, y, w, h)
        ctx.fillStyle = '#202a14'
        ctx.font = '10px sans-serif'
        ctx.fillText(type, panelX + 6, panelY + 12)
        renderer.beginOverhangs()
        renderer.renderBases(ctx, [building], [], scroll, true)
        renderer.renderOverhangs(ctx)
        renderer.renderOverlays(ctx, [building], scroll, true)
        const [ax, ay, aw, ah] = imageRect
        const fuelHover = type === 'helipad' ? renderer.getBuildingHudHoverLabel(building, scroll, ax + aw + 4, ay + ah / 2) : null
        const ammoHover = type === 'helipad' ? renderer.getBuildingHudHoverLabel(building, scroll, ax - 4, ay + ah / 2) : null
        const centerHover = type === 'helipad' ? renderer.getBuildingHudHoverLabel(building, scroll, ax + aw / 2, ay + ah / 2) : null
        results.push({ type, imageRect, selectionRect, healthRect, margin: buildingPerspective[type].marginWidth, left: ax - x, right: x + w - ax - aw, unchanged: before === JSON.stringify([building.x, building.y, building.width, building.height, building.health, building.owner]), fuelHover, ammoHover, centerHover,
          healthHover: renderer.getBuildingHudHoverLabel(building, scroll, ax + aw / 2, ay - 8) })
      })
      return results
    }, { density, mobile })
    await page.locator('canvas').screenshot({ path: info.outputPath('building-art-hud.png') })
    for (const item of result) {
      item.selectionRect.forEach((value, i) => expect(value, item.type).toBeCloseTo(item.imageRect[i]))
      item.healthRect.forEach((value, i) => expect(value, item.type).toBeCloseTo(item.imageRect[i]))
      expect(item.unchanged, item.type).toBe(true)
      expect(item.healthHover, item.type).toBe('health')
      if (item.margin) {
        expect(item.left, item.type).toBeGreaterThanOrEqual(6 - 1e-8)
        expect(item.right, item.type).toBeGreaterThanOrEqual(6 - 1e-8)
      }
    }
    const pad = result.find(item => item.type === 'helipad')
    expect(pad.fuelHover).toBe('fuel')
    expect(pad.ammoHover).toBe('ammo')
    expect(pad.centerHover).toBeNull()
  } finally { await context.close() }
}

test('[E15241] encloses actual prepared ordinary building art with its selected HUD on desktop', async({ browser }, info) => {
  await verifyArtworkHud(browser, info, false)
})

test('[E15242] encloses actual prepared ordinary building art with its selected HUD on a DPR3 phone', async({ browser }, info) => {
  await verifyArtworkHud(browser, info, true)
})
