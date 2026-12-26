import { expect, test } from '@playwright/test'
import { Buffer } from 'node:buffer'
import { gzipSync } from 'node:zlib'
import { writeFileSync } from 'node:fs'
import { loadSharedScenario } from './helpers/loadSharedScenario.js'

async function open(page) {
  await page.addInitScript(() => {
    localStorage.setItem('rts_tutorial_settings', JSON.stringify({ showTutorial:false,speechEnabled:false }))
    localStorage.setItem('rts_tutorial_progress', JSON.stringify({ completed:true,stepIndex:0 }))
  })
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
