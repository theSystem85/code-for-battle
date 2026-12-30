/**
 * FEAT-36d89a5c21d244fe85edf2ac2c19b292 (#1405, civilian solar array) and
 * FEAT-c95624c1df0b4e4191cb9a3ac31edec0 (#1406, civilian compute station),
 * with the FEAT-e011701c0c9e413aa30ac08afd441cd1 (#1404) completion feed.
 *
 * Real ordinary Research Center UI and real Buildings-queue timing on desktop
 * and 390px phone: individual perk unlocks, original sidebar artwork, no map
 * placement, exactly one presentation-only completion event per purchase,
 * volume pricing across purchases and persistence across a reload.
 */
import { expect, test } from '@playwright/test'
import { waitForLoadingScreenHidden } from './helpers/loadingScreen.js'

const SAVE_LABEL = 'Civilian Orbital E2E'
const OLDER_PAYLOADS = [
  { type: 'civilianSolarArray', perk: 'tc.orbit.solar', category: 'solar', image: 'orbital_solar_array_sidebar.webp', firstPrice: 2000, secondPrice: 1600, thirdPrice: 1280, capacity: 100, unit: 'MW' },
  { type: 'civilianComputeStation', perk: 'tc.orbit.compute', category: 'compute', image: 'orbital_compute_station_sidebar.webp', firstPrice: 2000, secondPrice: 1600, thirdPrice: 1280, capacity: 25, unit: 'abstract compute units' }
]
const NEW_PAYLOADS = [
  { type: 'civilianEarthObservation', perk: 'tc.orbit.observation', category: 'observation', image: 'orbital_earth_observation_sidebar.webp', firstPrice: 10000, secondPrice: 10000, thirdPrice: 10000, capacity: 1, unit: 'abstract observation units' },
  { type: 'civilianBroadbandRelay', perk: 'tc.orbit.broadband', category: 'broadband', image: 'orbital_broadband_relay_sidebar.webp', firstPrice: 2000, secondPrice: 1600, thirdPrice: 1280, capacity: 1, unit: 'abstract bandwidth units' }
]
const counter = (payload, count) => `${count} owned · ${count * payload.capacity} ${payload.unit}`


async function runCivilianOrbitalFlow(browser, width, [first, second] = OLDER_PAYLOADS, gateOnly = false, batchOnly = false) {
  const isMobile = width === 390
  const context = await browser.newContext({
    viewport: { width, height: 844 },
    deviceScaleFactor: 2,
    isMobile,
    hasTouch: isMobile,
    storageState: 'tests/e2e/headlessMutedStorageState.json'
  })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  try {
    await page.addInitScript(() => {
      localStorage.setItem('rts_tutorial_settings', JSON.stringify({ showTutorial: false, speechEnabled: false }))
      localStorage.setItem('rts_tutorial_progress', JSON.stringify({ completed: true, stepIndex: 0 }))
      const original = window.CanvasRenderingContext2D.prototype.drawImage
      window.civilianOrbitalLaunchDraws = 0
      const preparedPads = new WeakSet()
      window.CanvasRenderingContext2D.prototype.drawImage = function(image, ...args) {
        // Observe the exact launch pad crop, not a legacy backing-store
        // dimension (the prepared art now scales with building perspective).
        if (image instanceof window.HTMLImageElement && image.src.endsWith('/civilian_launch.webp') &&
            args.length === 8 && args[0] === 0 && args[1] === 0 && args[2] === 340 && args[3] === 530) {
          preparedPads.add(this.canvas)
        }
        if (image instanceof window.HTMLCanvasElement && args.length === 2 && preparedPads.has(image) && this.canvas.id === 'gameCanvas') {
          window.civilianOrbitalLaunchDraws++
        }
        return original.call(this, image, ...args)
      }
    })
    await page.goto('/?seed=31')
    await page.waitForFunction(() => window.gameInstance?.eventHandlers && window.gameInstance?.gameLoop)
    await waitForLoadingScreenHidden(page)
    const skipTutorial = page.getByRole('button', { name: 'Skip tutorial', exact: true })
    if (await skipTutorial.isVisible()) await skipTutorial.click()

    // Transparent fixture: the locked Full Base Test scenario already contains
    // an ordinary Research Center, Rocket Launch Base, Spaceship Factory and
    // Construction Yard. Research stars are granted as fixture setup (the same
    // pattern as the Research Center E2E); every unlock, build and completion
    // below runs through the real UI and the real queue.
    await page.evaluate(async() => {
      document.getElementById('benchmarkModalCloseBtn')?.click()
      await (await import('/src/saveGame.js')).loadGame('builtin:Full_Base_Test')
    })
    await page.waitForFunction(() => {
      const state = window.gameState
      return ['technologyResearchCenter', 'rocketLaunchBase', 'spaceshipFactory'].every(type =>
        state.buildings.some(building => building.type === type && building.owner === state.humanPlayer && building.health > 0))
    }, null, { timeout: 30000 })
    await page.evaluate(() => {
      window.setInterval(() => document.querySelector('.skip-video-btn')?.click(), 300)
      const state = window.gameState
      state.perks.owners[state.humanPlayer] = { earned: 12, spent: 0, owned: [], log: [] }
      if (Array.isArray(window.selectedUnitsRef)) window.selectedUnitsRef.length = 0
      window.gameInstance.productionController.syncTechTreeWithBuildings()
    })

    // Open the production Research Center modal via the same frontend
    // entry point used by its radial-menu command. The unrelated existing
    // map radial input is not the scope of this test; all perk unlock and
    // build interactions below use the real controls.
    const openResearch = async() => {
      await page.evaluate(async() => {
        const { openPerkTree } = await import('/src/ui/perks/perkTree.js')
        openPerkTree('research')
      })
      await expect(page.getByRole('heading', { name: 'Research Perks' })).toBeVisible()
    }
    await openResearch()

    // Both civilian perks exist under Orbital Engineering and start locked.
    const solarNode = page.locator(`[data-perk-id="${first.perk}"]`)
    const computeNode = page.locator(`[data-perk-id="${second.perk}"]`)
    await expect(solarNode).toBeVisible()
    await expect(computeNode).toBeVisible()
    await expect(solarNode).not.toHaveClass(/is-owned/)
    await expect(computeNode).not.toHaveClass(/is-owned/)
    if (first.category === 'observation') {
      await expect(solarNode.locator('.perk-node__cost .perk-star')).toHaveCount(3)
      await expect(computeNode.locator('.perk-node__cost .perk-star')).toHaveCount(2)
    }

    const holdUnlock = async nodeId => {
      // Focus the existing tree at the requested node through its public UI
      // entry point, so all siblings are reachable on a narrow phone canvas.
      await page.evaluate(async id => (await import('/src/ui/perks/perkTree.js')).openPerkTree('research', id), nodeId)
      const node = page.locator(`[data-perk-id="${nodeId}"]`)
      const badge = node.locator('.perk-node__badge')
      if (isMobile) {
        const session = await context.newCDPSession(page)
        const box = await badge.boundingBox()
        await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }] })
        await expect(node).toHaveClass(/is-owned/, { timeout: 8000 })
        await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
        await session.detach()
      } else {
        await badge.hover()
        await page.mouse.down()
        await expect(node).toHaveClass(/is-owned/, { timeout: 8000 })
        await page.mouse.up()
      }
    }
    await holdUnlock('tc.foundation')
    await holdUnlock('tc.orbit')
    // Individual unlock: only the solar payload blueprint opens up.
    await holdUnlock(first.perk)
    await expect(solarNode).toHaveClass(/is-owned/)
    await expect(computeNode).not.toHaveClass(/is-owned/)
    await page.screenshot({ path: test.info().outputPath(`research-${first.category}-${width}.png`) })
    await page.getByRole('button', { name: 'Close perk tree' }).click()

    await page.evaluate(() => window.gameInstance.productionController.activateTab('buildings'))
    const solarButton = page.locator(`[data-building-type="${first.type}"]`)
    const computeButton = page.locator(`[data-building-type="${second.type}"]`)
    await expect(solarButton).toBeVisible()
    await expect(solarButton).not.toHaveClass(/disabled/)
    // The compute entry stays locked until its own perk is researched.
    await expect(computeButton).toBeHidden()
    // Original sidebar artwork, not copies of the button art as map sprites.
    await solarButton.scrollIntoViewIfNeeded()
    await expect(solarButton.locator('img')).toHaveAttribute('data-src', `images/sidebar/${first.image}`)
    await expect.poll(() => solarButton.locator('img').evaluate((img, image) => img.complete && img.naturalWidth > 0 && img.src.includes(image), first.image)).toBe(true)
    await expect(solarButton.locator('.building-cost')).toHaveText(`$${first.firstPrice}`)
    await expect(solarButton.locator('.building-power')).toHaveText(counter(first, 0))

    const ownedSolar = () => page.evaluate(async category => {
      const mod = await import('/src/game/civilianOrbitalPayloads.js')
      return mod.getCivilianOrbitalOwnedCounts(window.gameState)[category]
    }, first.category)

    // Real queue: clicking queues the abstract payload. It never enters a
    // placement mode and never becomes a map building.
    await page.evaluate(() => {
      const state = window.gameState
      const slider = document.getElementById('speedMultiplier')
      if (slider) { slider.value = '5'; slider.dispatchEvent(new Event('input',{ bubbles:true })); slider.dispatchEvent(new Event('change',{ bubbles:true })) }
      const base = state.buildings.find(b => b.type === 'rocketLaunchBase' && b.owner === state.humanPlayer)
      const canvas = document.getElementById('gameCanvas')
      state.scrollOffset.x = Math.max(0, (base.x + base.width / 2) * 32 - canvas.clientWidth / 2)
      state.scrollOffset.y = Math.max(0, (base.y + base.height / 2) * 32 - 180)
    })
    if (batchOnly) {
      // One synchronous burst simulates stacked clicks on the real button,
      // with the normal production loop and decorative event listener intact.
      await solarButton.evaluate(button => { for (let i = 0; i < 11; i++) button.click() })
      await expect.poll(() => page.evaluate(() => window.gameState.civilianOrbitalHoldings.pendingCargo.length), { timeout: 60000 }).toBeGreaterThan(0)
      expect(await ownedSolar()).toBe(0)
      await expect.poll(ownedSolar, { timeout: 60000 }).toBe(10)
      const getFeed = () => page.evaluate(async() => (await import('/src/game/civilianOrbitalCompletionEvents.js')).getCivilianOrbitalRecentPayloadCompletions())
      expect((await getFeed()).map(event => event.cargo.length)).toEqual([10])
      await expect(solarButton).toHaveClass(/disabled/)
      await page.evaluate(() => { window.gameState.simulationTime = window.gameState.civilianOrbitalHoldings.returnReadyAt })
      await expect.poll(ownedSolar, { timeout: 60000 }).toBe(11)
      expect((await getFeed()).map(event => event.cargo.length)).toEqual([10, 1])
      expect(errors).toEqual([])
      return
    }
    await solarButton.click()
    // At 5× the queue may finish before Playwright returns from clicking.
    // Observe either an active real queue item or its completed owned count;
    // the exact once completion feed below still proves the real purchase.
    await expect.poll(async() => (await solarButton.evaluate(button => button.classList.contains('active'))) || await ownedSolar() === 1).toBe(true)
    expect(await page.evaluate(() => window.gameState.buildingPlacementMode)).toBeFalsy()
    expect(await page.evaluate(() => window.gameState.currentBuildingType)).toBeFalsy()

    // Real completion timing through the ordinary Buildings queue.
    await expect.poll(ownedSolar, { timeout: 60000 }).toBe(1)
    await expect(solarButton).not.toHaveClass(/active/)
    await expect(solarButton.locator('.building-cost')).toHaveText(`$${first.secondPrice}`)
    await expect(solarButton.locator('.building-power')).toHaveText(counter(first, 1))
    expect(await page.evaluate(type => window.gameState.buildings.some(building => building.type === type), first.type)).toBe(false)
    expect(await page.evaluate(() => window.gameState.buildingPlacementMode)).toBeFalsy()
    expect(await page.locator('.ready-for-placement').count()).toBe(0)

    // Exactly one presentation-only completion event referencing the own
    // existing launch base (#1404 visual-timeline prerequisite).
    const feed = await page.evaluate(async() => {
      const mod = await import('/src/game/civilianOrbitalCompletionEvents.js')
      return mod.getCivilianOrbitalRecentPayloadCompletions().map(event => ({
        kind: event.kind, type: event.type, category: event.category, owner: event.owner, launchBaseId: event.launchBase?.id
      }))
    })
    expect(feed).toHaveLength(1)
    expect(feed[0]).toMatchObject({ kind: 'civilian-orbital-payload-completed', type: first.type, category: first.category })
    const ownBaseId = await page.evaluate(() => window.gameState.buildings.find(building =>
      building.type === 'rocketLaunchBase' && building.owner === window.gameState.humanPlayer && building.health > 0)?.id)
    expect(feed[0].launchBaseId).toBe(ownBaseId)
    await expect.poll(() => page.evaluate(() => window.civilianOrbitalLaunchDraws), { timeout: 15000 }).toBeGreaterThan(0)

    // A real completion disables the card until the authored return ends.
    await expect(solarButton).toHaveClass(/disabled/)
    await expect(solarButton).toHaveAttribute('data-requirement', 'Waiting for Booster and Starship to return')
    await solarButton.click({ force: true })
    expect(await ownedSolar()).toBe(1)
    if (gateOnly) {
      // Unlock another nominal card during the ongoing presentation. The
      // cooldown is shared by this faction, not by individual payload type.
      await openResearch()
      await holdUnlock(second.perk)
      await page.getByRole('button', { name: 'Close perk tree' }).click()
      await expect(computeButton).toBeVisible()
      await expect(computeButton).toHaveClass(/disabled/)
      await computeButton.click({ force: true })
      const before = await page.evaluate(() => window.gameState.civilianOrbitalHoldings)
      expect(before[second.category]).toBe(0)
    }
    const finishReturn = async() => {
      // Fast-forward only fixture simulation time to the actual persisted
      // deadline; the production gate and card refresh remain the real path.
      await page.evaluate(() => {
        const state = window.gameState
        const readyAt = state.civilianOrbitalHoldings.returnReadyAt
        state.simulationTime = Math.max(state.simulationTime, readyAt)
      })
    }
    await finishReturn()
    await expect(solarButton).not.toHaveClass(/disabled/)
    if (gateOnly) {
      await expect(computeButton).not.toHaveClass(/disabled/)
      await computeButton.click()
      await expect.poll(() => page.evaluate(category => window.gameState.civilianOrbitalHoldings[category], second.category)).toBe(1)
      await expect(solarButton).toHaveClass(/disabled/)
      await expect(computeButton).toHaveClass(/disabled/)
      expect(errors).toEqual([])
      return
    }

    // Volume pricing: the second purchase costs 1600 and commits the ladder.
    await solarButton.click()
    await expect.poll(ownedSolar, { timeout: 60000 }).toBe(2)
    await expect(solarButton.locator('.building-cost')).toHaveText(`$${first.thirdPrice}`)
    await expect(solarButton.locator('.building-power')).toHaveText(counter(first, 2))
    const firstFeed = await page.evaluate(async() => (await import('/src/game/civilianOrbitalCompletionEvents.js')).getCivilianOrbitalRecentPayloadCompletions())
    expect(firstFeed).toHaveLength(2)
    expect(firstFeed.every(event => event.type === first.type && event.launchBase?.id === ownBaseId)).toBe(true)

    // Persistence: save, reload and load the ordinary save again.
    await page.evaluate(async label => {
      const mod = await import('/src/saveGame.js')
      await mod.saveGame(label)
    }, SAVE_LABEL)
    await page.reload()
    await page.waitForFunction(() => window.gameState?.gameStarted, null, { timeout: 60000 })
    await waitForLoadingScreenHidden(page)
    await page.evaluate(async key => {
      window.setInterval(() => document.querySelector('.skip-video-btn')?.click(), 300)
      await (await import('/src/saveGame.js')).loadGame(key)
    }, `rts_save_${SAVE_LABEL}`)
    await expect.poll(ownedSolar, { timeout: 30000 }).toBe(2)
    await page.evaluate(() => window.gameInstance.productionController.syncTechTreeWithBuildings())
    await expect(solarButton).toBeVisible()
    await expect(solarButton.locator('.building-cost')).toHaveText(`$${first.thirdPrice}`)
    await expect(solarButton.locator('.building-power')).toHaveText(counter(first, 2))

    // The second perk unlocks independently with its own 2000 first price.
    await openResearch()
    await holdUnlock(second.perk)
    await page.getByRole('button', { name: 'Close perk tree' }).click()
    await expect(computeButton).toBeVisible()
    await expect(computeButton).toHaveClass(/disabled/)
    await finishReturn()
    await expect(computeButton).not.toHaveClass(/disabled/)
    await computeButton.scrollIntoViewIfNeeded()
    await expect(computeButton.locator('img')).toHaveAttribute('data-src', `images/sidebar/${second.image}`)
    await expect.poll(() => computeButton.locator('img').evaluate((img, image) => img.complete && img.naturalWidth > 0 && img.src.includes(image), second.image)).toBe(true)
    await expect(computeButton.locator('.building-cost')).toHaveText(`$${second.firstPrice}`)
    await expect(computeButton.locator('.building-power')).toHaveText(counter(second, 0))

    await page.evaluate(() => {
      const slider = document.getElementById('speedMultiplier')
      if (slider) { slider.value = '5'; slider.dispatchEvent(new Event('input',{ bubbles:true })); slider.dispatchEvent(new Event('change',{ bubbles:true })) }
    })
    await computeButton.click()
    await expect.poll(() => page.evaluate(async category => (await import('/src/game/civilianOrbitalPayloads.js')).getCivilianOrbitalOwnedCounts(window.gameState)[category], second.category), { timeout: 60000 }).toBe(1)
    await expect(computeButton.locator('.building-cost')).toHaveText(`$${second.secondPrice}`)
    await expect(computeButton.locator('.building-power')).toHaveText(counter(second, 1))
    expect(await page.evaluate(type => window.gameState.buildings.some(b => b.type === type), second.type)).toBe(false)
    const secondFeed = await page.evaluate(async() => (await import('/src/game/civilianOrbitalCompletionEvents.js')).getCivilianOrbitalRecentPayloadCompletions())
    expect(secondFeed).toHaveLength(1)
    expect(secondFeed[0]).toMatchObject({ type: second.type, category: second.category, launchBase: { id: ownBaseId } })
    await expect.poll(() => page.evaluate(() => window.civilianOrbitalLaunchDraws), { timeout: 15000 }).toBeGreaterThan(0)
    await page.screenshot({ path: test.info().outputPath(`orbital-${first.category}-${width}.png`) })
    expect(errors).toEqual([])
  } finally {
    await context.close()
  }
}

test.describe('civilian orbital payloads', () => {
  test('[E11281] builds civilian orbital payloads through the ordinary queue on desktop', async({ browser }) => {
    test.setTimeout(240000)
    await runCivilianOrbitalFlow(browser, 1280)
  })

  test('[E11282] builds civilian orbital payloads through the ordinary queue on a 390px phone', async({ browser }) => {
    test.setTimeout(240000)
    await runCivilianOrbitalFlow(browser, 390)
  })
})

test('[E13342] builds civilian Earth observation and broadband relay through the normal desktop UI', async({ browser }) => {
  test.setTimeout(240000)
  await runCivilianOrbitalFlow(browser, 1280, NEW_PAYLOADS)
})

test('[E13343] builds civilian Earth observation and broadband relay through the normal phone UI', async({ browser }) => {
  test.setTimeout(240000)
  await runCivilianOrbitalFlow(browser, 390, NEW_PAYLOADS)
})

test('[E15231] blocks every unlocked nominal orbital card through the return and enables new builds when it ends', async({ browser }) => {
  test.setTimeout(120000)
  await runCivilianOrbitalFlow(browser, 1240, OLDER_PAYLOADS, true)
})

test('[E98400] stacked orbital production waits for ten items and dispatches the remaining item after return', async({ browser }) => {
  test.setTimeout(180000)
  await runCivilianOrbitalFlow(browser, 1240, OLDER_PAYLOADS, false, true)
})
