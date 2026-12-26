import { expect, test } from '@playwright/test'

test('[E14250] prepared building grid covers rear artwork only and respects discovery at both camera scales', async({ page }, info) => {
  await page.route('**/building-grid', route => route.fulfill({ contentType: 'text/html', body: '<canvas></canvas>' }))
  await page.goto('/building-grid')
  const result = await page.evaluate(async() => {
    const { getGameRenderer } = await import('/src/rendering.js')
    const { gameState } = await import('/src/gameState.js')
    const { buildingData } = await import('/src/data/buildingData.js')
    const { buildingPerspective } = await import('/src/rendering/buildingPerspective.js')
    const renderer = getGameRenderer().buildingRenderer
    const canvas = document.querySelector('canvas')
    canvas.width = 1200
    canvas.height = 1760
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    const entries = (await (await fetch('/images/prepared/sprite-manifest.json')).json()).entries
    const sprites = new Map()
    const types = [...Object.keys(buildingPerspective), 'droneFactory', 'fireDepartment', 'helipad',
      'hospital', 'planeFactory', 'powerPlant', 'oreRefinery', 'shipyard', 'teslaCoil', 'vehicleFactory',
      'vehicleWorkshop', 'turretGunV1', 'turretGunV2', 'turretGunV3', 'rocketTurret']
    const references = ['airstrip', 'artilleryTurret', 'concreteWallCross', 'concreteWallHorizontal', 'concreteWallVertical', 'mineClearance']
    await Promise.all(entries.filter(e => types.includes(e.id.split(':')[1]) || references.includes(e.id.split(':')[1]) || e.id === 'unit:ambulance:base').map(async e => {
      const image = new Image()
      image.src = e.variants[1].path
      await image.decode()
      sprites.set(e.id, { ...e, image })
    }))
    renderer.setPreparedSpriteRegistry(sprites)
    gameState.shadowOfWarEnabled = false
    const vehicle = sprites.get('unit:ambulance:base').image
    function draw(type, x, y, damaged, zoom, pan) {
      const { width, height } = buildingData[type]
      const b = { x: 4, y: 4, width, height, type, owner: 'player2', health: damaged ? 10 : 100, maxHealth: 100 }
      const scroll = { x: 128 - x + pan, y: 128 - y + pan }
      ctx.setTransform(zoom, 0, 0, zoom, 0, 0)
      renderer.beginOverhangs()
      renderer.renderBases(ctx, [b], [], scroll)
      const center = x - pan + width * 16
      const rear = y - pan - 36
      const front = y - pan + height * 32 - 12
      for (const cy of [rear, front]) ctx.drawImage(vehicle, center - 16, cy - 16, 32, 32)
      const read = cy => ctx.getImageData((center - 12) * zoom, (cy - 12) * zoom, 24 * zoom, 24 * zoom).data
      const before = [read(rear), read(front)]
      renderer.renderOverhangs(ctx)
      return [rear, front].map((cy, i) => read(cy).reduce((n, v, j) => n + (v !== before[i][j]), 0))
    }
    const checks = []
    for (const zoom of [1, 2]) {
      ctx.clearRect(0, 0, 1200, 1440)
      checks.push(draw('rocketLaunchBase', 80, 160, false, zoom, 17))
      checks.push(draw('fireDepartment', 300, 160, false, zoom, 17))
      gameState.shadowOfWarEnabled = true
      gameState.visibilityMap = Array.from({ length: 10 }, () => Array.from({ length: 10 }, () => ({ discovered: true, visible: false })))
      checks.push(draw('rocketLaunchBase', 80, 160, true, zoom, 17))
      gameState.shadowOfWarEnabled = false
    }
    ctx.resetTransform()
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    types.forEach((type, i) => {
      const x = i % 5 * 240
      const y = Math.floor(i / 5) * 288
      ctx.fillStyle = i % 2 ? '#7a8248' : '#cda976'
      ctx.fillRect(x, y, 240, 288)
      ctx.fillStyle = '#111'
      ctx.fillText(type, x + 8, y + 14)
      const left = x + 120 - buildingData[type].width * 16
      ctx.strokeStyle = '#fff'
      ctx.strokeRect(left, y + 110, buildingData[type].width * 32, buildingData[type].height * 32)
      draw(type, left, y + 110, false, 1, 0)
    })
    // Flat and pivot-constrained reference art, including legacy assets.
    ctx.fillStyle = '#cda976'
    ctx.fillRect(0, 1440, 1200, 320)
    references.forEach((type, i) => {
      const sprite = sprites.get(`building:${type}:base`)
      const x = i === 0 ? 24 : 460 + (i - 1) * 145
      ctx.fillStyle = '#111'
      ctx.fillText(type, x, 1480)
      ctx.drawImage(sprite.image, x, 1510, sprite.logicalWidth, sprite.logicalHeight)
    })
    // A southern overhang must win even if supplied before the northern one.
    const paint = (color) => {
      const source = document.createElement('canvas')
      source.width = source.height = 32
      const draw = source.getContext('2d')
      draw.fillStyle = color
      draw.fillRect(0, 0, 32, 32)
      return source
    }
    renderer.beginOverhangs()
    renderer.drawBuildingImageNatural(ctx, paint('#00ff00'), 1130, 1700, 32, 32, 1732, 1, '', 1770)
    renderer.drawBuildingImageNatural(ctx, paint('#ff0000'), 1130, 1700, 32, 32, 1732, 1, '', 1750)
    renderer.renderOverhangs(ctx)
    const stacked = Array.from(ctx.getImageData(1140, 1710, 1, 1).data)
    ctx.fillStyle = '#cda976'
    ctx.fillRect(1130, 1700, 32, 32)
    return { checks, stacked }
  })
  await page.locator('canvas').screenshot({ path: info.outputPath('building-grid.png') })
  for (const i of [0, 3]) {
    expect(result.checks[i][0]).toBeGreaterThan(100)
    expect(result.checks[i][1]).toBe(0)
    expect(result.checks[i + 1]).toEqual([0, 0])
    expect(result.checks[i + 2]).toEqual([0, 0])
  }
  expect(result.stacked).toEqual([0, 255, 0, 255])
})


test('[E14251] the active launch tower overhang never paints the pad over a foreground ground mark', async({ page }, info) => {
  await page.route('**/launch-overhang-fixture', route => route.fulfill({ contentType: 'text/html', body: '<canvas width="500" height="500"></canvas>' }))
  await page.goto('/launch-overhang-fixture')
  const result = await page.evaluate(async() => {
    const { installCivilianLaunchTest, drawCivilianLaunch, drawCivilianLaunchForeground } = await import('/src/rendering/civilianLaunch.js')
    const base = { type: 'rocketLaunchBase', owner: 'player1', health: 600, x: 8, y: 8, width: 3, height: 3 }
    const state = { humanPlayer: 'player1', buildings: [base], simulationTime: 5000, scrollOffset: { x: 0, y: 0 } }
    installCivilianLaunchTest(state)
    const button = [...document.querySelectorAll('button')].find(button => button.textContent === 'Replay')
    await button.onclick()
    const canvas = document.querySelector('canvas'), ctx = canvas.getContext('2d', { willReadFrequently: true })
    ctx.fillStyle = '#7a8248'
    ctx.fillRect(0, 0, 500, 500)
    const first = drawCivilianLaunch(ctx, base, state, 200, 200, 'base-lower')
    ctx.fillStyle = '#00ffff'
    ctx.fillRect(230, 120, 45, 70)
    ctx.fillRect(230, 205, 45, 60)
    const upperBefore = ctx.getImageData(230, 120, 45, 70).data
    const lowerBefore = ctx.getImageData(230, 205, 45, 60).data
    const second = drawCivilianLaunch(ctx, base, state, 200, 200, 'base-upper')
    const count = (after, before) => after.reduce((n, value, i) => n + (value !== before[i]), 0)
    const upper = count(ctx.getImageData(230, 120, 45, 70).data, upperBefore)
    const lower = count(ctx.getImageData(230, 205, 45, 60).data, lowerBefore)
    const foreground = drawCivilianLaunchForeground(ctx, state)
    const duplicate = drawCivilianLaunchForeground(ctx, state)
    return { first, second, upper, lower, foreground, duplicate }
  })
  await page.locator('canvas').screenshot({ path: info.outputPath('launch-overhang.png') })
  expect(result).toMatchObject({ first: true, second: true, lower: 0, foreground: true, duplicate: false })
  expect(result.upper).toBeGreaterThan(100)
})
