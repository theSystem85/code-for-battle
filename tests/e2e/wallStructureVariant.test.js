import { expect, test } from '@playwright/test'

test('[E99830] a completed ordinary building card mounts a single persisted structure on an owned wall', async({ page }) => {
  test.setTimeout(120000)
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.addInitScript(() => {
    localStorage.setItem('cfb-story-intro-v1', 'seen')
    localStorage.setItem('rts_tutorial_settings', JSON.stringify({ showTutorial: false, speechEnabled: false }))
    localStorage.setItem('rts_tutorial_progress', JSON.stringify({ completed: true, stepIndex: 0 }))
  })
  await page.goto('/?seed=23&size=64&players=1&tutorial=0')
  await expect(page.locator('#loadingScreen')).toHaveClass(/loading-screen--hidden/, { timeout: 60000 })
  const target = await page.evaluate(async() => {
    const { createBuilding, placeBuilding, isTileValid, isBuildingFootprintInBuildRange } = await import('/src/buildings.js')
    const { productionQueue } = await import('/src/productionQueue.js')
    const { fixedOccupancyCount } = await import('/src/game/occupancyTags.js')
    const gs = window.gameState
    gs.gamePaused = true
    gs.shadowOfWarEnabled = false
    const rect = document.getElementById('gameCanvas').getBoundingClientRect()
    const grid = gs.mapGrid
    const free = (x, y) => grid[y]?.[x]?.type === 'land' && !grid[y][x].landLevel &&
      !grid[y][x].building && !grid[y][x].seedCrystal && !grid[y][x].noBuild &&
      fixedOccupancyCount(gs.occupancyMap[y][x]) === 0 &&
      isTileValid(x, y, grid, gs.units, gs.buildings, gs.factories, 'concreteWall')
    // Prepare only an ordinary empty wall fixture on genuinely free terrain.
    let chosen
    for (let y = 4; y < grid.length - 4 && !chosen; y++) {
      for (let x = 4; x < grid[y].length - 4; x++) {
        const px = rect.left + x * 32 + 16 - gs.scrollOffset.x
        const py = rect.top + y * 32 + 16 - gs.scrollOffset.y
        if (px < rect.left + 60 || py < rect.top + 60 || px > rect.right - 60 || py > rect.bottom - 60 ||
            document.elementFromPoint(px, py)?.id !== 'gameCanvas') continue
        if (free(x - 1, y) && free(x, y) && free(x + 1, y)) { chosen = { x, y, px, py }; break }
      }
    }
    if (!chosen) return null
    for (const x of [chosen.x - 1, chosen.x, chosen.x + 1]) {
      const wall = { ...createBuilding('concreteWall', x, chosen.y), owner: gs.humanPlayer, constructionFinished: true }
      gs.buildings.push(wall)
      placeBuilding(wall, grid, gs.occupancyMap, { recordTransition: false })
    }
    const wall = grid[chosen.y][chosen.x].building
    const button = document.querySelector('[data-building-type="turretGunV1"]')
    // Model a completed production order without advancing any simulation.
    // The usual ready-queue UI entry and actual canvas click perform placement.
    productionQueue.completedBuildings.push({ type: 'turretGunV1', button, completionReceiptId: null })
    button.classList.add('ready-for-placement')
    productionQueue.startReadyBuildingPlacement(false)
    window.gameInstance.gameLoop.requestRender()
    return { ...chosen, wallId: wall.id, owner: wall.owner,
      before: fixedOccupancyCount(gs.occupancyMap[chosen.y][chosen.x]),
      overlayValid: isTileValid(chosen.x, chosen.y, grid, gs.units, gs.buildings, gs.factories, 'turretGunV1'),
      inRange: isBuildingFootprintInBuildRange('turretGunV1', chosen.x, chosen.y, gs.buildings, gs.factories, gs.humanPlayer) }
  })
  expect(target).toBeTruthy()
  expect(target).toMatchObject({ before: 1, overlayValid: true, inRange: true })
  await page.mouse.click(target.px, target.py)
  const inspect = () => page.evaluate(async({ x, y, owner, wallId }) => {
    const { fixedOccupancyCount } = await import('/src/game/occupancyTags.js')
    const { getGameRenderer } = await import('/src/rendering.js')
    const { buildingHudArtBounds } = await import('/src/rendering/buildingPerspective.js')
    const gs = window.gameState
    const b = gs.mapGrid[y][x].building
    const renderer = getGameRenderer().buildingRenderer
    if (!b) return null
    return { type: b.type, owner: b.owner, wallPedestal: b.wallPedestal === true, health: b.health, maxHealth: b.maxHealth,
      sameOwner: b.owner === owner, oldWallExists: gs.buildings.some(item => item.id === wallId),
      count: gs.buildings.filter(item => item.x === x && item.y === y).length,
      occupancy: fixedOccupancyCount(gs.occupancyMap[y][x]),
      connected: renderer.getConcreteWallImageKey(gs.mapGrid[y][x - 1].building, gs.mapGrid),
      art: buildingHudArtBounds(b, 32, 32) }
  }, target)
  await expect.poll(inspect).toMatchObject({ type: 'turretGunV1', wallPedestal: true, health: 360, maxHealth: 360,
    sameOwner: true, oldWallExists: false, count: 1, occupancy: 1, connected: 'concreteWallHorizontal',
    art: { x: 0, y: -18, width: 32, height: 50 } })
  // Check that the normal renderer can publish the prepared decorative layer
  // while all gameplay remains paused.
  const alphaPainted = () => page.evaluate(async({ x, y }) => {
    const { getGameRenderer } = await import('/src/rendering.js')
    const { getPreparedSprite } = await import('/src/rendering/prepared/preparedSpritePipeline.js')
    const renderer = getGameRenderer().buildingRenderer
    if (!getPreparedSprite('building:wallPedestal:base')) return false
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 80
    const ctx = canvas.getContext('2d')
    const gs = window.gameState
    renderer.renderWallPedestal(ctx, gs.mapGrid[y][x].building, gs.mapGrid, 20, 20, 32, 32)
    const alpha = ctx.getImageData(35, 38, 1, 1).data[3]
    return alpha > 0
  }, target)
  await expect.poll(alphaPainted, { timeout: 30000 }).toBe(true)
  // Mark the visual fixture complete, without running any simulation or
  // testing interactions, to inspect the final integrated artwork.
  await page.evaluate(({ x, y }) => {
    window.gameState.mapGrid[y][x].building.constructionFinished = true
    window.gameInstance.gameLoop.requestRender()
  }, target)
  await page.mouse.click(target.px, target.py)
  await expect.poll(() => page.evaluate(({ x, y }) => {
    const b = window.gameState.mapGrid[y][x].building
    return b.selected && window.selectedUnitsRef.includes(b)
  }, target)).toBe(true)
  await page.waitForTimeout(300)
  await page.screenshot({ path: test.info().outputPath('wall-pedestal-placement.png') })
  // Persist the composite with damage in its ordinary HP value; loading must
  // preserve the flag, the amount, and exactly one occupied structure.
  await page.evaluate(({ x, y }) => { window.gameState.mapGrid[y][x].building.health = 287 }, target)
  if (await page.locator('#saveLoadToggle').getAttribute('aria-expanded') !== 'true') await page.click('#saveLoadToggle')
  await page.fill('#saveLabelInput', 'Wall pedestal round trip')
  await page.click('#saveGameBtn')
  const saved = page.locator('.save-game-label-button').filter({ hasText: 'Wall pedestal round trip' })
  await expect(saved).toBeVisible()
  await page.evaluate(({ x, y }) => { window.gameState.mapGrid[y][x].building.health = 240 }, target)
  await saved.click()
  await expect(page.locator('#loadingScreen')).toHaveClass(/loading-screen--hidden/, { timeout: 60000 })
  await expect.poll(inspect, { timeout: 30000 }).toMatchObject({ wallPedestal: true, health: 287, maxHealth: 360,
    count: 1, occupancy: 1, oldWallExists: false, connected: 'concreteWallHorizontal' })
})
