import { test, expect } from '@playwright/test'

test.describe('Enemy harvester stuck rescan', () => {
  /** @type {string[]} */
  let consoleErrors = []

  test.beforeEach(async({ page }) => {
    consoleErrors = []

    page.on('console', msg => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text())
      }
    })

    page.on('pageerror', error => {
      consoleErrors.push(`Page error: ${error.message}`)
    })

    await page.addInitScript(() => {
      localStorage.setItem('tutorial-settings', JSON.stringify({ showTutorial: false, speechEnabled: false }))
      localStorage.setItem('tutorial-progress', JSON.stringify({ completed: true, stepIndex: 0 }))
    })
  })

  test('[E00029] enemy AI rescans every 60s and reassigns stuck harvester ore tile', async({ page }) => {
    test.setTimeout(120000)

    await page.goto('/?seed=17')
    await page.waitForSelector('#gameCanvas', { state: 'visible', timeout: 30000 })

    await page.waitForFunction(() => {
      const gs = window.gameState
      return Boolean(gs?.gameStarted && !gs.gamePaused && window.cheatSystem && window.gameInstance?.units)
    }, { timeout: 30000 })

    const setup = await page.evaluate(() => {
      const gs = window.gameState
      const units = window.gameInstance.units
      const humanPlayer = gs.humanPlayer || 'player1'
      const enemyPlayer = humanPlayer === 'player1' ? 'player2' : 'player1'
      const knownUnitIds = new Set(units.map(u => u.id))

      gs.cursorX = 40 * 32
      gs.cursorY = 40 * 32
      window.cheatSystem.processCheatCode(`harvester 1 ${enemyPlayer}`)

      const spawnedHarvester = units.find(u => !knownUnitIds.has(u.id) && u.type === 'harvester' && u.owner === enemyPlayer)
      if (!spawnedHarvester) {
        return { error: 'Failed to spawn enemy harvester' }
      }

      const stand = {
        x: spawnedHarvester.tileX,
        y: spawnedHarvester.tileY
      }
      const originTile = { x: stand.x + 6, y: stand.y }
      const alternateTile = { x: stand.x + 8, y: stand.y }
      const mapHeight = gs.mapGrid.length
      const mapWidth = gs.mapGrid[0]?.length || 0
      if (originTile.x >= mapWidth || alternateTile.x >= mapWidth || stand.y >= mapHeight) {
        return { error: 'Map is too small for the stuck-harvester ore pair' }
      }

      for (let y = 0; y < mapHeight; y++) {
        for (let x = 0; x < mapWidth; x++) {
          const tile = gs.mapGrid[y][x]
          if (!tile) continue
          tile.ore = false
          tile.seedCrystal = false
        }
      }

      const markOre = tilePos => {
        const tile = gs.mapGrid[tilePos.y][tilePos.x]
        tile.ore = true
        tile.seedCrystal = false
        tile.oreDensity = 1
        tile.type = tile.type === 'water' || tile.type === 'rock' ? 'land' : tile.type
      }
      // The harvester stands off its assigned field so ordinary arrival logic
      // does not start harvesting. Only the alternate tile remains mineable.
      gs.mapGrid[stand.y][stand.x].ore = false
      markOre(alternateTile)

      const now = Number.isFinite(gs.simulationTime) ? gs.simulationTime : 0
      spawnedHarvester.path = []
      spawnedHarvester.moveTarget = null
      spawnedHarvester.oreField = { x: originTile.x, y: originTile.y }
      spawnedHarvester.oreCarried = 0
      spawnedHarvester.harvesting = false
      spawnedHarvester.unloadingAtRefinery = false
      spawnedHarvester.manualOreTarget = null
      spawnedHarvester.lastHarvesterOrePathCalcTime = now
      spawnedHarvester.lastEnemyAiHarvesterStuckSample = {
        x: spawnedHarvester.x,
        y: spawnedHarvester.y,
        time: now - 61000
      }

      const stuckScanKey = `${enemyPlayer}LastHarvesterStuckScanTime`
      gs[stuckScanKey] = now - 61000
      if (!gs.targetedOreTiles || typeof gs.targetedOreTiles !== 'object') {
        gs.targetedOreTiles = {}
      }
      gs.targetedOreTiles[`${originTile.x},${originTile.y}`] = spawnedHarvester.id

      window.__enemyHarvesterStuckE2E = {
        enemyPlayer,
        harvesterId: spawnedHarvester.id,
        originalOreKey: `${originTile.x},${originTile.y}`,
        alternateOreKey: `${alternateTile.x},${alternateTile.y}`
      }

      return { ok: true }
    })

    expect(setup.error || null).toBeNull()

    const resultHandle = await page.waitForFunction(() => {
      const tracker = window.__enemyHarvesterStuckE2E
      if (!tracker) return false
      const harvester = (window.gameInstance?.units || []).find(u => u.id === tracker.harvesterId)
      if (!harvester || !harvester.oreField) return false

      const currentOreKey = `${harvester.oreField.x},${harvester.oreField.y}`
      if (currentOreKey === tracker.originalOreKey) return false

      return {
        currentOreKey,
        originalOreKey: tracker.originalOreKey,
        switchedToAlternate: currentOreKey === tracker.alternateOreKey,
        hasPath: Array.isArray(harvester.path) && harvester.path.length > 0,
        targetedBySelf: window.gameState?.targetedOreTiles?.[currentOreKey] === harvester.id
      }
    }, { timeout: 45000 })

    const result = await resultHandle.jsonValue()

    expect(result.currentOreKey).not.toBe(result.originalOreKey)
    expect(result.switchedToAlternate).toBe(true)
    expect(result.hasPath).toBe(true)
    expect(result.targetedBySelf).toBe(true)
    const criticalErrors = consoleErrors.filter(error =>
      !error.includes('Failed to load milestone video') &&
      !error.includes('favicon') &&
      !error.includes('404') &&
      !error.includes('net::ERR')
    )
    expect(criticalErrors, `Console errors encountered:\n${criticalErrors.join('\n')}`).toEqual([])
  })
})
