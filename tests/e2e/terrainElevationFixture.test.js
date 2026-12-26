import { expect, test } from '@playwright/test'
import { Buffer } from 'node:buffer'
import { gzipSync } from 'node:zlib'
import { writeFileSync } from 'node:fs'
import { loadSharedScenario } from './helpers/loadSharedScenario.js'

async function open(page, flat = '100') {
  await page.addInitScript(flat => {
    if (flat !== null && localStorage.getItem('mapLandFlattening') === null) localStorage.setItem('mapLandFlattening', flat)
    localStorage.setItem('rts_tutorial_settings', JSON.stringify({ showTutorial:false,speechEnabled:false }))
    localStorage.setItem('rts_tutorial_progress', JSON.stringify({ completed:true,stepIndex:0 }))
  }, flat)
  await page.goto('/?seed=212&size=64&players=2')
  await ready(page)
}

async function ready(page) {
  await page.waitForFunction(() => window.gameState?.gameStarted)
  await expect(page.locator('#loadingScreen')).toBeHidden({ timeout:60000 })
  await page.evaluate(() => document.getElementById('benchmarkModalCloseBtn')?.click())
}

const click = (page,id) => page.locator('#' + id).evaluate(button => button.click())
const signature = page => page.evaluate(() => window.gameState.mapGrid.map(row => row.map(tile => tile.landLevel || 0).join('')).join('/'))

async function apply(page,value) {
  await page.locator('#mapLandFlattening').evaluate((input,value) => {
    input.value = value
    input.dispatchEvent(new Event('input',{ bubbles:true }))
  },value)
  await expect(page.locator('#mapSettingsApplyBtn')).toBeEnabled()
  await click(page,'mapSettingsApplyBtn')
  await page.waitForFunction(value => window.gameState.mapLandFlattening === value,value)
  // The committed settings snapshot is updated only after the async terrain
  // publication finishes. This avoids capturing the old map/loading overlay.
  await expect(page.locator('#mapSettingsApplyBtn')).toHaveAttribute('data-pending','false',{ timeout:60000 })
  await ready(page)
}

test('[E11281] applies relief to a normal map and persists the setting through reload',async({ page },info) => {
  test.setTimeout(120000)
  await open(page)
  expect(await signature(page)).not.toContain('1')
  await apply(page,0)
  await expect.poll(() => signature(page)).toContain('-1')
  const original = await signature(page)
  await page.evaluate(() => Object.assign(window.gameState.scrollOffset,{ x:260.25,y:1178.5 }))
  await page.waitForTimeout(1100)
  await page.screenshot({ path:info.outputPath('generated.png') })
  await page.evaluate(() => {
    Object.assign(window.gameState.scrollOffset,{ x:720.25,y:120.5 })
    window.gameInstance.gameLoop.requestRender()
  })
  await page.waitForTimeout(300)
  await page.screenshot({ path:info.outputPath('relief.png') })
  await page.reload()
  await ready(page)
  await expect(page.locator('#mapLandFlattening')).toHaveValue('0')
  expect(await signature(page)).toBe(original)
  await apply(page,100)
  await expect.poll(() => signature(page)).not.toContain('1')
})

for (const mobile of [false,true]) {
  test('[E11282] edits land with ' + (mobile ? 'touch' : 'Shift') + ' and restores an ordinary save',async({ browser },info) => {
    test.setTimeout(120000)
    const page = await browser.newPage({ viewport:{ width:mobile ? 390 : 1280,height:844 },hasTouch:mobile,deviceScaleFactor:mobile ? 2 : 1,storageState:'tests/e2e/headlessMutedStorageState.json' })
    try {
      await open(page)
      if (mobile) await page.locator('#mobileSidebarExpandBtn').click()
      await page.locator('#mapSettingsToggle').click()
      await page.locator('#mapEditModeBtn').click()
      await page.locator('#mapEditRelief').click()
      await page.locator('#mapEditLower').scrollIntoViewIfNeeded()
      await page.screenshot({ path:info.outputPath('controls.png') })
      if (mobile) {
        await page.locator('#mapEditDraw').tap()
        await expect.poll(() => page.locator('#gameCanvas').evaluate(canvas => canvas.getBoundingClientRect().left)).toBe(0)
        await expect(page.locator('body')).toHaveClass(/sidebar-condensed/)
      }
      await expect(page.locator('#mapEditRelief')).toHaveAttribute('aria-pressed','true')
      const point = await page.evaluate(() => {
        const g = window.gameState
        const rect = document.getElementById('gameCanvas').getBoundingClientRect()
        for (let y = 10; y < 50; y++) for (let x = 10; x < 50; x++) {
          const t = g.mapGrid[y][x]
          if (!t || t.building || t.cliffLevel || t.cliffApproach || t.cityBuilding || !g.mapGrid.slice(y - 1,y + 2).every(row => row.slice(x - 1,x + 2).every(t => t.type === 'land'))) continue
          g.scrollOffset.x = x * 32 - 120
          g.scrollOffset.y = y * 32 - 180
          return { x,y,px:rect.left + 136,py:rect.top + 196 }
        }
      })
      const read = () => page.evaluate(({ x,y }) => window.gameState.mapGrid[y][x].landLevel || 0,point)
      const paint = () => mobile ? page.touchscreen.tap(point.px,point.py) : page.mouse.click(point.px,point.py)
      await paint()
      expect(await read()).toBe(1)
      if (mobile) await page.locator('#landUndo').tap()
      else await page.locator('#mapEditUndoRelief').click()
      await expect.poll(read).toBe(0)
      if (mobile) {
        await page.locator('#landLower').tap()
        await expect(page.locator('#landLower')).toHaveAttribute('aria-pressed','true')
      }
      else await page.keyboard.down('Shift')
      await paint()
      if (!mobile) await page.keyboard.up('Shift')
      expect(await read()).toBe(-1)
      await page.screenshot({ path:info.outputPath('brush.png') })
      await page.evaluate(async() => {
        const { saveGame, loadGame } = await import('/src/saveGame.js')
        saveGame('Elevation')
        const { undoRelief } = await import('/src/mapEditor.js')
        undoRelief()
        await loadGame('rts_save_Elevation')
      })
      await ready(page)
      expect(await read()).toBe(-1)
    } finally {await page.close()}
  })
}

test('[E11283] displays the selected service truck on a generated slope',async({ page },info) => {
  const id = info.title.match(/E\d{5}/)[0]
  if (process.env.GENERATE_RELIEF_SAVE) {
    await open(page)
    await apply(page,0)
    await page.waitForFunction(() => window.gameState.mapGrid.some(row => row.some(t => t.landLevel)))
    const save = await page.evaluate(async() => {
      const { saveGame } = await import('/src/saveGame.js')
      const { decodeSaveObject } = await import('/src/saveFormat.js')
      const { getStoredItem } = await import('/src/storage/indexedDbStorage.js')
      const { createUnit } = await import('/src/units.js')
      const gs = window.gameState
      gs.gamePaused = true
      gs.shadowOfWarEnabled = false
      for (let y = 10; y < 54; y++) for (let x = 10; x < 54; x++) {
        const row = gs.mapGrid[y]
        if (row[x].landLevel !== -1 || row[x - 1].landLevel || row[x + 1].landLevel !== -1) continue
        const truck = createUnit({ owner:gs.humanPlayer },'ammunitionTruck',x,y)
        Object.assign(truck,{ id:'relief-truck',direction:0,selected:true })
        gs.units.push(truck)
        gs.scrollOffset.x = x * 32 - 220.25
        gs.scrollOffset.y = y * 32 - 240.5
        saveGame('Land relief')
        return decodeSaveObject(getStoredItem('rts_save_Land relief'))
      }
    })
    expect(save).toBeTruthy()
    writeFileSync('tests/fixtures/dev-scenarios/' + id + '.json.gz',gzipSync(JSON.stringify(save)))
    return
  }
  await loadSharedScenario(page,id,'relief-truck',true)
  const visual = await page.evaluate(async() => {
    const gs = window.gameState
    const truck = gs.units.find(u => u.id === 'relief-truck')
    gs.gamePaused = true
    gs.shadowOfWarEnabled = false
    truck.selected = true
    window.selectedUnitsRef.splice(0,window.selectedUnitsRef.length,truck)
    gs.scrollOffset.x = truck.x - 220.25
    gs.scrollOffset.y = truck.y - 240.5
    const prototype = window.CanvasRenderingContext2D.prototype
    const { transform,stroke } = prototype
    let tilted = false, orange = false
    prototype.transform = function(...args) {
      if (args[0] === 1 && args[1] > 0 && args[2] === 0 && args[3] === 1) tilted = true
      return transform.apply(this,args)
    }
    prototype.stroke = function(...args) {
      if (this.strokeStyle === '#ff933e') orange = true
      return stroke.apply(this,args)
    }
    try {
      for (let frame = 0; frame < 8; frame++) {
        window.gameInstance.gameLoop.requestRender()
        await new Promise(requestAnimationFrame)
      }
      return { tilted,orange }
    } finally { Object.assign(prototype,{ transform,stroke }) }
  })
  expect(visual).toEqual({ tilted:true,orange:true })
  expect(await page.evaluate(() => {
    const truck = window.selectedUnitsRef[0]
    return window.gameState.mapGrid[truck.tileY][truck.tileX].landLevel
  })).toBe(-1)
  await page.screenshot({ path:info.outputPath('service.png') })
  await page.setViewportSize({ width:390,height:844 })
  const client = await page.context().newCDPSession(page)
  await client.send('Emulation.setDeviceMetricsOverride',{ width:390,height:844,deviceScaleFactor:1.5,mobile:true })
  await client.send('Emulation.setTouchEmulationEnabled',{ enabled:true })
  await page.waitForFunction(() => window.innerWidth === 390 && window.innerHeight === 844)
  await page.waitForTimeout(600)
  await client.send('Emulation.setPageScaleFactor',{ pageScaleFactor:1.125 })
  await expect.poll(() => page.evaluate(() => window.devicePixelRatio)).toBe(1.5)
  await page.evaluate(async() => {
    const gs = window.gameState
    const truck = window.selectedUnitsRef[0]
    gs.scrollOffset.x = truck.x - 156.5
    gs.scrollOffset.y = truck.y - 220.25
    for (let frame = 0; frame < 8; frame++) {
      window.gameInstance.gameLoop.requestRender()
      await new Promise(requestAnimationFrame)
    }
  })
  const { data } = await client.send('Page.captureScreenshot',{ format:'png' })
  const bytes = Buffer.from(data,'base64')
  expect(bytes.readUInt32BE(16)).toBeLessThan(bytes.readUInt32BE(20))
  writeFileSync(info.outputPath('service-phone.png'),bytes)
  await client.detach()
})

test('[E11284] scrolls the generated map on a verified hardware adapter @perf',async({ page }) => {
  test.skip(process.env.RELIEF_GPU !== '1','Requires a hardware GPU')
  await open(page)
  const adapter = await page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl')
    const ext = gl?.getExtension('WEBGL_debug_renderer_info')
    return ext && gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)
  })
  test.skip(!adapter || /software|swiftshader|llvmpipe|fallback/i.test(adapter) || !/Apple M|NVIDIA|Radeon|Intel/i.test(adapter),'No verified hardware backend')
  await apply(page,0)
  await page.waitForFunction(() => window.gameState.mapGrid.some(row => row.some(t => t.landLevel)))
  const report = await page.evaluate(async() => {
    const gs = window.gameState
    const loop = window.gameInstance.gameLoop
    const fps = loop.fpsDisplay
    const original = fps.reportFrameBreakdown
    gs.gamePaused = true
    gs.shadowOfWarEnabled = false
    const samples = []
    const before = performance.memory?.usedJSHeapSize
    fps.reportFrameBreakdown = function(frame) {
      samples.push(frame)
      return original.call(this,frame)
    }
    const canvas = document.getElementById('gameCanvas')
    const width = gs.mapGrid[0].length * 32 - canvas.clientWidth
    const height = gs.mapGrid.length * 32 - canvas.clientHeight
    const passes = []
    try {
      for (let pass = 0; pass < 3; pass++) {
        const times = []
        let last = await new Promise(requestAnimationFrame)
        for (let i = 0; i < 120; i++) {
          gs.scrollOffset.x = width * (1 - Math.abs(1 - i / 60))
          gs.scrollOffset.y = height * i / 120
          loop.requestRender()
          const now = await new Promise(requestAnimationFrame)
          times.push(now - last)
          last = now
        }
        times.sort((a,b) => a - b)
        passes.push({ fps:120000 / times.reduce((a,b) => a + b),p95:times[113],p99:times[118],max:times[119],missed:times.filter(t => t > 1000 / 60).length })
      }
    } finally {fps.reportFrameBreakdown = original}
    const mean = key => samples.reduce((n,f) => n + f[key],0) / samples.length
    return { passes,frames:samples.length,update:mean('updateMs'),render:mean('renderMs'),before,after:performance.memory?.usedJSHeapSize,dpr:canvas.width / canvas.clientWidth,backend:gs.renderStats?.gpuTerrain?.backend }
  })
  console.log(JSON.stringify({ adapter,report }))
  expect(report.frames).toBeGreaterThan(0)
})

async function setNumberInput(page,id,value) {
  await page.locator('#' + id).evaluate((input,value) => {
    input.value = String(value)
    input.dispatchEvent(new Event('input',{ bubbles:true }))
  },value)
}

test('[E11285] applies independent highest and deepest levels and persists them through reload',async({ page }) => {
  test.setTimeout(120000)
  await open(page)
  await page.locator('#mapSettingsToggle').click()
  await setNumberInput(page,'mapLandFlattening',0)
  await setNumberInput(page,'mapLandMaxLevel',4)
  await setNumberInput(page,'mapLandDeepLevel',3)
  await expect(page.locator('#mapSettingsApplyBtn')).toBeEnabled()
  await click(page,'mapSettingsApplyBtn')
  await page.waitForFunction(() => window.gameState.mapLandMaxLevel === 4 && window.gameState.mapLandDeepLevel === 3)
  await expect(page.locator('#mapSettingsApplyBtn')).toHaveAttribute('data-pending','false',{ timeout:60000 })
  await ready(page)
  // The settings state is assigned before async map regeneration completes.
  // Wait for the actual new terrain rather than inspecting its old flat grid.
  await page.waitForFunction(() => window.gameState.mapGrid.some(row => row.some(t => t.landLevel > 1)) &&
    window.gameState.mapGrid.some(row => row.some(t => t.landLevel < -1)), null, { timeout:15000 })
  const levels = await page.evaluate(() => window.gameState.mapGrid.flat().map(tile => tile.landLevel || 0))
  expect(Math.max(...levels)).toBeLessThanOrEqual(4)
  expect(Math.min(...levels)).toBeGreaterThanOrEqual(-3)
  expect(levels.some(z => z > 1)).toBe(true)
  expect(levels.some(z => z < -1)).toBe(true)
  await page.reload()
  await ready(page)
  await expect(page.locator('#mapLandMaxLevel')).toHaveValue('4')
  await expect(page.locator('#mapLandDeepLevel')).toHaveValue('3')
  expect(await page.evaluate(() => window.gameState.mapLandMaxLevel)).toBe(4)
})

test('[E11286] enters Map Edit mode automatically when Terrain elevation is selected',async({ browser }) => {
  test.setTimeout(120000)
  for (const mobile of [false,true]) {
    const page = await browser.newPage({
      viewport:{ width:mobile ? 390 : 1280,height:844 },
      hasTouch:mobile,
      deviceScaleFactor:mobile ? 2 : 1,
      storageState:'tests/e2e/headlessMutedStorageState.json'
    })
    try {
      await open(page)
      if (mobile) await page.locator('#mobileSidebarExpandBtn').click()
      await page.locator('#mapSettingsToggle').click()
      expect(await page.evaluate(() => window.gameState.mapEditMode)).toBe(false)
      // Tap/click the elevation tool without entering Edit Mode first.
      if (mobile) await page.locator('#mapEditRelief').tap()
      else await page.locator('#mapEditRelief').click()
      await expect(page.locator('#mapEditRelief')).toHaveAttribute('aria-pressed','true')
      expect(await page.evaluate(() => window.gameState.mapEditMode)).toBe(true)
      expect(await page.evaluate(() => window.gameState.gamePaused)).toBe(true)
      await expect(page.locator('#mapEditModeBtn')).toHaveText('Exit Edit Mode')
      await expect(page.locator('#mapEditReliefTools')).toBeVisible()
      await expect(page.locator('#mapEditBrushSize')).toBeVisible()
      // Toggling the tool off keeps Edit Mode active and the controls consistent.
      if (mobile) await page.locator('#mapEditRelief').tap()
      else await page.locator('#mapEditRelief').click()
      await expect(page.locator('#mapEditRelief')).toHaveAttribute('aria-pressed','false')
      expect(await page.evaluate(() => window.gameState.mapEditMode)).toBe(true)
      await expect(page.locator('#mapEditModeBtn')).toHaveText('Exit Edit Mode')
    } finally { await page.close() }
  }
})

test('[E11287] raises a multi-tile footprint with the brush size control and undoes it',async({ browser },info) => {
  test.setTimeout(120000)
  for (const mobile of [false,true]) {
    const page = await browser.newPage({
      viewport:{ width:mobile ? 390 : 1280,height:844 },
      hasTouch:mobile,
      deviceScaleFactor:mobile ? 2 : 1,
      storageState:'tests/e2e/headlessMutedStorageState.json'
    })
    try {
      await open(page)
      if (mobile) await page.locator('#mobileSidebarExpandBtn').click()
      await page.locator('#mapSettingsToggle').click()
      if (mobile) await page.locator('#mapEditRelief').tap()
      else await page.locator('#mapEditRelief').click()
      await page.locator('#mapEditBrushSize').selectOption('3')
      await expect(page.locator('#mapEditBrushSize')).toHaveValue('3')
      if (mobile) {
        // The floating touch toolbar mirrors the sidebar brush size.
        await page.locator('#mapEditDraw').tap()
        await expect.poll(() => page.locator('#gameCanvas').evaluate(canvas => canvas.getBoundingClientRect().left)).toBe(0)
        await expect(page.locator('body')).toHaveClass(/sidebar-condensed/)
        await expect(page.locator('#landBrushSize')).toBeVisible()
        await expect(page.locator('#landBrushSize')).toHaveValue('3')
      }
      const point = await page.evaluate(() => {
        const g = window.gameState
        const rect = document.getElementById('gameCanvas').getBoundingClientRect()
        const plain = t => t && t.type === 'land' && !t.building && !t.cliffLevel && !t.cliffApproach &&
          !t.cityBuilding && !t.landLevel && !t.bridge && !t.airstripStreet && !t.cityStreet
        for (let y = 12; y < 52; y++) for (let x = 12; x < 52; x++) {
          // Require a full 5x5 of plain land so the 3x3 footprint and its
          // shoreline buffer are unambiguously editable.
          let open = true
          for (let j = y - 2; j <= y + 2 && open; j++) for (let i = x - 2; i <= x + 2; i++) {
            if (!plain(g.mapGrid[j]?.[i])) { open = false; break }
          }
          if (!open) continue
          g.scrollOffset.x = x * 32 - 120
          g.scrollOffset.y = y * 32 - 180
          return { x,y,px:rect.left + 136,py:rect.top + 196 }
        }
        return null
      })
      expect(point).toBeTruthy()
      const levelAt = (x,y) => page.evaluate(({ x,y }) => window.gameState.mapGrid[y][x].landLevel || 0, { x,y })
      if (mobile) await page.touchscreen.tap(point.px,point.py)
      else await page.mouse.click(point.px,point.py)
      // A 3x3 footprint centred on the painted tile is raised by one.
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        expect(await levelAt(point.x + dx,point.y + dy)).toBe(1)
      }
      await page.screenshot({ path:info.outputPath(mobile ? 'brush-3x3-phone.png' : 'brush-3x3-desktop.png') })
      if (mobile) await page.locator('#landUndo').tap()
      else await page.locator('#mapEditUndoRelief').click()
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        expect(await levelAt(point.x + dx,point.y + dy)).toBe(0)
      }
    } finally { await page.close() }
  }
})

test('[E11288] keeps relief transitions seamless and the contour smooth on an irregular shape',async({ page },info) => {
  test.setTimeout(120000)
  await open(page)
  await apply(page,0)
  const report = await page.evaluate(async() => {
    const gs = window.gameState
    const { prepareRelief, drawRelief, surfaceAt, drawTierRing, hasRelief } = await import('/src/rendering/landRelief.js')
    const { createUnit } = await import('/src/units.js')
    gs.gamePaused = true
    gs.shadowOfWarEnabled = false
    // Find a plain 7x7 area and author an irregular stepped/diagonal relief
    // shape with mixed levels across it.
    const plain = t => t && t.type === 'land' && !t.building && !t.cliffLevel && !t.cliffApproach &&
      !t.cityBuilding && !t.bridge && !t.airstripStreet && !t.cityStreet && !t.landLevel
    let ox = -1, oy = -1
    for (let y = 8; y < 56 && ox < 0; y++) for (let x = 8; x < 56; x++) {
      let open = true
      for (let j = y; j < y + 7 && open; j++) for (let i = x; i < x + 7; i++) {
        if (!plain(gs.mapGrid[j][i])) { open = false; break }
      }
      if (open) { ox = x; oy = y; break }
    }
    if (ox < 0) return { error: 'no plain area found' }
    const shape = [
      // West arm raised, centre column descending, east arm depressed, so the
      // supplied-radius ring crosses high-contrast tier boundaries.
      [ox + 0,oy + 2,3],[ox + 1,oy + 2,3],[ox + 2,oy + 2,2],
      [ox + 3,oy + 1,1],[ox + 3,oy + 2,-1],[ox + 3,oy + 3,-2],
      [ox + 4,oy + 2,-2],[ox + 5,oy + 2,-3],[ox + 6,oy + 2,-3],
      [ox + 2,oy + 1,2],[ox + 4,oy + 3,-3],[ox + 2,oy + 3,-1]
    ]
    for (const [x,y,z] of shape) gs.mapGrid[y][x].landLevel = z
    prepareRelief(gs.mapGrid, true, undefined, undefined, 1)
    if (!hasRelief(gs.mapGrid)) return { error: 'relief layers missing' }
    // 1. The shared surface is continuous across every edge of the shape.
    let worstEdge = 0
    for (let y = oy; y < oy + 7; y++) for (let x = ox; x < ox + 7; x++) {
      for (const t of [0.2,0.5,0.8]) {
        worstEdge = Math.max(worstEdge,
          Math.abs(surfaceAt(gs.mapGrid, x + 0.5 + 1e-9, y + t) - surfaceAt(gs.mapGrid, x + 0.5 - 1e-9, y + t)),
          Math.abs(surfaceAt(gs.mapGrid, x + t, y + 0.5 + 1e-9) - surfaceAt(gs.mapGrid, x + t, y + 0.5 - 1e-9)))
      }
    }
    // 2. End-to-end: bake and draw the relief, then verify no hard alpha step
    //    remains across any internal tile boundary (the owner screenshot artifact).
    const canvas = document.createElement('canvas')
    canvas.width = 7 * 32
    canvas.height = 7 * 32
    const ctx = canvas.getContext('2d')
    drawRelief(ctx, gs.mapGrid, { x: ox * 32, y: oy * 32 }, ox, oy, ox + 7, oy + 7)
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data
    const alphaAt = (x,y) => data[(y * canvas.width + x) * 4 + 3]
    let worstBoundary = 0, worstInner = 0
    for (let y = 0; y < canvas.height; y++) {
      for (let b = 1; b < 7; b++) {
        worstBoundary = Math.max(worstBoundary, Math.abs(alphaAt(b * 32 - 1, y) - alphaAt(b * 32, y)))
      }
      for (let x = 0; x < canvas.width - 1; x++) {
        worstInner = Math.max(worstInner, Math.abs(alphaAt(x, y) - alphaAt(x + 1, y)))
      }
    }
    for (let x = 0; x < canvas.width; x++) {
      for (let b = 1; b < 7; b++) {
        worstBoundary = Math.max(worstBoundary, Math.abs(alphaAt(x, b * 32 - 1) - alphaAt(x, b * 32)))
      }
      for (let y = 0; y < canvas.height - 1; y++) {
        worstInner = Math.max(worstInner, Math.abs(alphaAt(x,y) - alphaAt(x,y + 1)))
      }
    }
    // A real fractional-offset Canvas composite must not create grid lines
    // inside a uniform shaded plateau (1x/2x and fractional 1.5x backing).
    const plateau = Array.from({ length: 7 }, () => Array.from({ length: 7 }, () => ({ type:'land', landLevel: 1 })))
    const fractional = []
    for (const density of [1,1.5,2]) {
      const probe = document.createElement('canvas')
      probe.width = probe.height = 7 * 32 * density
      const probeCtx = probe.getContext('2d',{ willReadFrequently:true })
      probeCtx.scale(density,density)
      prepareRelief(plateau,true,undefined,undefined,density)
      drawRelief(probeCtx,plateau,{ x:0.25,y:0.5 },0,0,7,7)
      const image = probeCtx.getImageData(0,0,probe.width,probe.height).data
      const alpha = (x,y) => image[(y * probe.width + x) * 4 + 3]
      const middle = Math.round(112 * density)
      const xEdge = Math.round((96 - 0.25) * density)
      const yEdge = Math.round((96 - 0.5) * density)
      const values = [alpha(xEdge - 1,middle),alpha(xEdge,middle),alpha(middle,yEdge - 1),alpha(middle,yEdge)]
      fractional.push({ density, values })
    }
    // 3. The display-only contour uses only the supplied radius and eases
    //    through intermediate palette colours at tier boundaries.
    const colors = new Set()
    const radii = new Set()
    const mock = {
      save() {}, restore() {}, beginPath() {}, fillText() {},
      arc(cx,cy,r) { radii.add(r) },
      stroke() { colors.add(this.strokeStyle) }
    }
    const truck = createUnit({ owner: gs.humanPlayer }, 'ammunitionTruck', ox + 3, oy + 2)
    drawTierRing(mock, gs.mapGrid, truck, 300, 300, 96, 800, 600)
    const contour = { radii: [...radii], colorCount: colors.size, hasNeutral: colors.has('#e8f4ff') }
    // 4. Viewport clipping: an offscreen ring draws nothing.
    radii.clear()
    drawTierRing(mock, gs.mapGrid, truck, -500, -500, 96, 800, 600)
    contour.culled = radii.size === 0
    // Place and select the truck for the visual screenshots.
    Object.assign(truck, { id:'contour-truck', direction:0, selected:true })
    gs.units.push(truck)
    window.selectedUnitsRef.splice(0, window.selectedUnitsRef.length, truck)
    gs.scrollOffset.x = (ox + 3) * 32 - 220
    gs.scrollOffset.y = (oy + 2) * 32 - 200
    for (let frame = 0; frame < 8; frame++) {
      window.gameInstance.gameLoop.requestRender()
      await new Promise(requestAnimationFrame)
    }
    return { ox, oy, worstEdge, worstBoundary, worstInner, contour, fractional }
  })
  expect(report.error).toBeUndefined()
  expect(report.worstEdge).toBeLessThan(1e-6)
  // One pixel step is legitimate gradient; the legacy seam jumped saturated
  // alpha on both sides (a full 255 swing with flipped light direction).
  expect(report.worstBoundary).toBeLessThanOrEqual(Math.max(report.worstInner * 1.5, 4) + 1)
  for (const { values } of report.fractional) {
    expect(Math.min(...values)).toBeGreaterThan(30)
    expect(Math.max(...values) - Math.min(...values)).toBeLessThanOrEqual(1)
  }
  expect(report.contour.radii).toEqual([96])
  expect(report.contour.colorCount).toBeGreaterThan(3)
  expect(report.contour.hasNeutral).toBe(true)
  expect(report.contour.culled).toBe(true)
  await page.screenshot({ path:info.outputPath('contour.png') })
  await page.evaluate(async() => {
    const selected = window.selectedUnitsRef[0]
    selected.selected = false
    window.selectedUnitsRef.splice(0,window.selectedUnitsRef.length)
    for (let frame = 0; frame < 4; frame++) {
      window.gameInstance.gameLoop.requestRender()
      await new Promise(requestAnimationFrame)
    }
    window.terrainReviewSelected = selected
  })
  await page.screenshot({ path:info.outputPath('relief-diagonal.png') })
  await page.evaluate(() => {
    const selected = window.terrainReviewSelected
    delete window.terrainReviewSelected
    selected.selected = true
    window.selectedUnitsRef.splice(0,window.selectedUnitsRef.length,selected)
  })
  // Varied DPR/zoom must keep the transitions seamless (owner screenshot check).
  const client = await page.context().newCDPSession(page)
  await client.send('Emulation.setDeviceMetricsOverride',{ width:1280,height:844,deviceScaleFactor:2,mobile:false })
  await page.waitForFunction(() => window.devicePixelRatio === 2)
  await page.evaluate(async() => {
    const { prepareRelief } = await import('/src/rendering/landRelief.js')
    prepareRelief(window.gameState.mapGrid, true, undefined, undefined, 2)
    for (let frame = 0; frame < 8; frame++) {
      window.gameInstance.gameLoop.requestRender()
      await new Promise(requestAnimationFrame)
    }
  })
  await page.screenshot({ path:info.outputPath('contour-dpr2.png') })
  // Scrolling with the relief at the viewport edge keeps clipping correct.
  await page.evaluate(() => {
    const truck = window.selectedUnitsRef[0]
    window.gameState.scrollOffset.x = truck.x - 40
    window.gameState.scrollOffset.y = truck.y - 30
    window.gameInstance.gameLoop.requestRender()
  })
  await page.waitForTimeout(300)
  await page.screenshot({ path:info.outputPath('contour-edge.png') })
  await client.detach()
})

test('[E15191] generates new land with 70 percent flattening and preserves a flat choice', async({ page }) => {
  test.setTimeout(120000)
  await open(page, null)
  await expect(page.locator('#mapLandFlattening')).toHaveValue('70')
  await expect.poll(() => signature(page)).toContain('1')
  await apply(page,100)
  await expect.poll(() => signature(page)).not.toContain('1')
  await page.reload()
  await ready(page)
  await expect(page.locator('#mapLandFlattening')).toHaveValue('100')
})
