import { test, expect } from '@playwright/test'

// The only new behavior is local decorative playback of a real own order.
test('[E14010] real guest own orbital completion draws once and rejoining never replays old launches @slow', async({ browser, baseURL }, info) => {
  test.setTimeout(160000)
  test.skip(process.env.PLAYWRIGHT_MULTIPLAYER_MODE !== 'headless', 'Requires isolated local signaling')
  const contexts = await Promise.all([0, 1].map(() => browser.newContext({ serviceWorkers: 'block' })))
  try {
    for (const context of contexts) {
      await context.route('**/*', route => new URL(route.request().url()).origin === baseURL ? route.continue() : route.abort())
      await context.addInitScript(() => {
        localStorage.setItem('rts_tutorial_settings', JSON.stringify({ showTutorial: false, speechEnabled: false }))
        localStorage.setItem('rts_tutorial_progress', JSON.stringify({ completed: true, stepIndex: 0 }))
        localStorage.setItem('cfb-story-intro-v1', 'seen')
        const original = window.CanvasRenderingContext2D.prototype.drawImage
        const pads = new WeakSet(), plumes = new WeakSet()
        window.guestOrbitalVisualDraws = { pads: 0, plumes: 0 }
        window.CanvasRenderingContext2D.prototype.drawImage = function(image, ...args) {
          if (image instanceof window.HTMLImageElement && image.src.endsWith('/civilian_launch.webp') && args.length === 8) {
            if (args[0] === 0 && args[1] === 0 && args[2] === 340 && args[3] === 530) pads.add(this.canvas)
            if (args[0] === 812 && args[1] === 20 && args[2] === 188 && args[3] === 280) plumes.add(this.canvas)
          }
          if (image instanceof window.HTMLCanvasElement && args.length === 2 && this.canvas.id === 'gameCanvas') {
            if (pads.has(image)) window.guestOrbitalVisualDraws.pads++
            if (plumes.has(image)) window.guestOrbitalVisualDraws.plumes++
          }
          return original.call(this, image, ...args)
        }
      })
    }
    const [host, guest] = await Promise.all(contexts.map(context => context.newPage()))
    await host.goto(baseURL + '/?seed=4&size=64&players=2', { waitUntil: 'domcontentloaded' })
    await host.waitForFunction(() => window.gameState?.gameStarted === true && document.getElementById('loadingScreen')?.classList.contains('loading-screen--hidden'))
    if (!await host.evaluate(() => window.gameState.gamePaused)) await host.locator('#pauseBtn').click()
    await host.evaluate(async() => {
      const { createBuilding, placeBuilding } = await import('/src/buildings.js')
      const { grantPerkStars, applyPerkPurchase } = await import('/src/perks/perkState.js')
      const state = window.gameState
      // The production route must activate without explicit test opt-in.
      if (!state.orbitalPurchaseLaneEnabled || state.orbitalPurchaseRuntime) throw new Error('Unexpected default lane state')
      state.units.length = 0
      state.money = 50000
      for (const factory of state.factories) if (factory.owner === 'player2' || factory.id === 'player2') factory.budget = 50000
      for (const owner of ['player1', 'player2']) {
        for (const type of ['constructionYard', 'powerPlant', 'oreRefinery', 'vehicleFactory', 'technologyResearchCenter', 'rocketLaunchBase', 'spaceshipFactory', 'civilianReceiverStation']) {
          if (state.buildings.some(building => building.type === type && building.owner === owner && building.health > 0)) continue
          let placed = false
          for (let y = 8; y < 52 && !placed; y++) {
            for (let x = 8; x < 52; x++) {
              const candidate = createBuilding(type, x, y)
              const free = Array.from({ length: candidate.height }, (_, dy) => Array.from({ length: candidate.width }, (_, dx) => {
                const tile = state.mapGrid[y + dy]?.[x + dx]
                return tile?.type === 'land' && !tile.building && !tile.seedCrystal && !tile.impassable
              })).flat().every(Boolean)
              if (!free) continue
              candidate.owner = owner
              candidate.constructionFinished = true
              candidate.power = 0 // equal ordinary test power, no grid mechanic changed
              state.buildings.push(candidate)
              placeBuilding(candidate, state.mapGrid)
              placed = true
              break
            }
          }
          if (!placed) throw new Error(`No fixture location for ${type}`)
        }
        for (const building of state.buildings) if (building.owner === owner) building.power = 0
        grantPerkStars({ owner }, 30)
        for (const perk of ['tc.foundation', 'tc.orbit', 'tc.orbit.solar', 'tc.orbit.compute', 'tc.orbit.observation', 'tc.orbit.broadband']) {
          if (!applyPerkPurchase(owner, perk).ok) throw new Error(`Fixture research failed: ${owner} ${perk}`)
        }
      }
    })
    await host.locator('#multiplayerToggle').scrollIntoViewIfNeeded()
    if (await host.locator('#multiplayerToggle').getAttribute('aria-expanded') !== 'true') await host.locator('#multiplayerToggle').click()
    await host.getByTestId('multiplayer-invite-player2').click()
    const modal = host.locator('.multiplayer-qr-modal.visible')
    const invite = await modal.locator('.multiplayer-qr-modal__link-input').first().inputValue()
    await modal.locator('.multiplayer-qr-modal__close').click()
    await guest.goto(invite, { waitUntil: 'domcontentloaded' })
    await guest.locator('#remoteAliasInput').fill('Orbital Fixture Guest')
    await guest.locator('#remoteInviteSubmit').click()
    await guest.waitForFunction(() => window.gameState?.multiplayerSession?.status === 'connected' && window.gameState.humanPlayer === 'player2' &&
      document.getElementById('loadingScreen')?.classList.contains('loading-screen--hidden') &&
      window.gameState.buildings.some(building => building.type === 'rocketLaunchBase' && building.owner === 'player2'))
    await host.waitForFunction(async() => (await import('/src/network/webrtcSession.js')).getActiveHostMonitor('player2')?.activeSession?.dataChannel?.readyState === 'open')
    if (await host.evaluate(() => window.gameState.gamePaused)) await host.locator('#pauseBtn').click()
    await host.waitForFunction(() => Boolean(window.gameState.orbitalPurchaseRuntime))
    await guest.waitForFunction(() => Boolean(window.gameState.remoteOrbitalPurchaseView))
    const centerOwnBase = page => page.evaluate(() => {
      const state = window.gameState
      const base = state.buildings.find(b => b.type === 'rocketLaunchBase' && b.owner === state.humanPlayer && b.health > 0)
      if (!base) throw new Error('No local launch base')
      state.scrollOffset.x = Math.max(0, base.x * 32 - 200)
      state.scrollOffset.y = Math.max(0, base.y * 32 - 200)
      return base.id
    })
    const observe = page => page.evaluate(async() => {
      const { getCivilianOrbitalRecentPayloadCompletions } = await import('/src/game/civilianOrbitalCompletionEvents.js')
      const { hasLaunchPreview } = await import('/src/rendering/civilianLaunch.js')
      const { readOwnOrbitalOrderView } = await import('/src/game/orbitalPurchaseRuntime.js')
      const state = window.gameState
      const base = state.buildings.find(b => b.type === 'rocketLaunchBase' && b.owner === state.humanPlayer && b.health > 0)
      return { counts: readOwnOrbitalOrderView(state)?.counts, feed: getCivilianOrbitalRecentPayloadCompletions().map(event => ({ type: event.type, owner: event.owner, base: event.launchBase?.id })),
        active: hasLaunchPreview(base), draws: { ...window.guestOrbitalVisualDraws } }
    })
    // Existing real private host/guest channel also proves the ordinary
    // receiver grid projection survives a fresh invite. Fixture ground
    // buildings all use zero power, while the existing yard contributes +50.
    const guestGrid = page => page.evaluate(async() => {
      const { readOwnerReceiverDisplaySnapshot } = await import('/src/game/civilianReceiver.js')
      const grid = readOwnerReceiverDisplaySnapshot(window.gameState)?.grid
      return { net: grid ? grid.production - grid.consumption : null,
        display: document.getElementById('energyText')?.textContent }
    })
    const hostOwnerBalance = owner => host.evaluate(party => window.gameState.powerSupplyByOwner?.[party], owner)
    const buy = async page => {
      await page.evaluate(() => window.gameInstance.productionController.activateTab('buildings'))
      const card = page.locator('[data-building-type="civilianSolarArray"]')
      await expect(card).toBeVisible()
      await expect(card).not.toHaveClass(/disabled/)
      await card.scrollIntoViewIfNeeded()
      const box = await card.boundingBox()
      await page.mouse.click(box.x + box.width / 2, box.y + box.height * 0.25)
    }
    const guestBase = await centerOwnBase(guest)
    await expect.poll(() => guestGrid(guest)).toMatchObject({ net: 50, display: '50 MW' })
    expect(await observe(guest)).toMatchObject({ counts: { solar: 0 }, feed: [], active: false, draws: { pads: 0, plumes: 0 } })
    await buy(guest)
    await expect.poll(() => observe(guest), { timeout: 20000 }).toMatchObject({ counts: { solar: 1 }, feed: [{ type: 'civilianSolarArray', owner: 'player2', base: guestBase }], active: true })
    await expect.poll(() => guestGrid(guest)).toMatchObject({ net: 150, display: '150 MW' })
    expect(await hostOwnerBalance('player2')).toBe(150)
    expect(await hostOwnerBalance('player1')).toBe(50)
    // Observe actual existing prepared map artwork and a moving flight phase,
    // not just a completion record or a manual preview.
    await expect.poll(async() => (await observe(guest)).draws.pads, { timeout: 15000 }).toBeGreaterThan(0)
    await expect.poll(async() => (await observe(guest)).draws.plumes, { timeout: 30000 }).toBeGreaterThan(0)
    await guest.screenshot({ path: info.outputPath('guest-own-launch.png'), animations: 'disabled' })
    // Many real host snapshots have already arrived: a single ordinal stays a single visual event.
    expect((await observe(guest)).feed).toHaveLength(1)
    expect(await observe(host)).toMatchObject({ counts: { solar: 0 }, feed: [], active: false, draws: { pads: 0, plumes: 0 } })

    // Real ordinary kick and fresh re-invite. The guest account persists but
    // its initial snapshot must not replay old purchases or visuals.
    if (!await host.evaluate(() => window.gameState.gamePaused)) await host.locator('#pauseBtn').click()
    await host.locator('#multiplayerToggle').scrollIntoViewIfNeeded()
    if (await host.locator('#multiplayerToggle').getAttribute('aria-expanded') !== 'true') await host.locator('#multiplayerToggle').click()
    await host.getByTestId('multiplayer-kick-player2').click()
    await expect(host.getByTestId('multiplayer-invite-player2')).toBeVisible()
    await host.getByTestId('multiplayer-invite-player2').click()
    const nextInvite = await modal.locator('.multiplayer-qr-modal__link-input').first().inputValue()
    expect(nextInvite).not.toBe(invite)
    await modal.locator('.multiplayer-qr-modal__close').click()
    await guest.close()
    const rejoined = await contexts[1].newPage()
    await rejoined.goto(nextInvite, { waitUntil: 'domcontentloaded' })
    await rejoined.locator('#remoteAliasInput').fill('Rejoined Launch Fixture')
    await rejoined.locator('#remoteInviteSubmit').click()
    await rejoined.waitForFunction(() => window.gameState?.multiplayerSession?.status === 'connected' && window.gameState.humanPlayer === 'player2' &&
      document.getElementById('loadingScreen')?.classList.contains('loading-screen--hidden') && Boolean(window.gameState.remoteOrbitalPurchaseView))
    await host.waitForFunction(async() => (await import('/src/network/webrtcSession.js')).getActiveHostMonitor('player2')?.activeSession?.dataChannel?.readyState === 'open')
    if (await host.evaluate(() => window.gameState.gamePaused)) await host.locator('#pauseBtn').click()
    expect(await centerOwnBase(rejoined)).toBe(guestBase)
    await expect.poll(() => observe(rejoined)).toMatchObject({ counts: { solar: 1 }, feed: [], active: false, draws: { pads: 0, plumes: 0 } })
    await expect.poll(() => guestGrid(rejoined)).toMatchObject({ net: 150, display: '150 MW' })
    await rejoined.waitForTimeout(500)
    expect(await observe(rejoined)).toMatchObject({ feed: [], active: false, draws: { pads: 0, plumes: 0 } })
    await host.evaluate(() => { const state = window.gameState; state.simulationTime = Math.max(state.simulationTime, state.orbitalPurchaseRuntime.accounts.player2.returnReadyAt) })
    await expect.poll(() => rejoined.evaluate(() => window.gameState.remoteOrbitalPurchaseView.view.returnBlocked)).toBe(false)
    await buy(rejoined)
    await expect.poll(() => observe(rejoined), { timeout: 20000 }).toMatchObject({ counts: { solar: 2 }, feed: [{ type: 'civilianSolarArray', owner: 'player2', base: guestBase }], active: true })
    await expect.poll(async() => (await observe(rejoined)).draws.plumes, { timeout: 30000 }).toBeGreaterThan(0)
    await expect.poll(() => guestGrid(rejoined)).toMatchObject({ net: 250, display: '250 MW' })
    expect(await hostOwnerBalance('player2')).toBe(250)
    expect(await hostOwnerBalance('player1')).toBe(50)
    expect((await observe(rejoined)).feed).toHaveLength(1)
    expect((await observe(host)).feed).toEqual([])
  } finally {
    await Promise.all(contexts.map(context => context.close()))
  }
})
