import { test, expect } from '@playwright/test'

// Transport-stage experiment only, deliberately off by default. This real
// player invite exercises the dedicated host command and owner snapshot before
// the existing sidebar is routed to it. No operational effects or map objects.
test('[E13860] symmetric orbital accounting uses the real private host and guest channels @slow', async({ browser, baseURL }) => {
  test.skip(process.env.PLAYWRIGHT_MULTIPLAYER_MODE !== 'headless', 'Requires isolated local signaling')
  const contexts = await Promise.all([0, 1].map(() => browser.newContext({ serviceWorkers: 'block' })))
  const type = 'civilianSolarArray'
  try {
    for (const context of contexts) {
      await context.route('**/*', route => new URL(route.request().url()).origin === baseURL ? route.continue() : route.abort())
      await context.addInitScript(() => {
        localStorage.setItem('rts_tutorial_settings', JSON.stringify({ showTutorial: false, speechEnabled: false }))
        localStorage.setItem('rts_tutorial_progress', JSON.stringify({ completed: true, stepIndex: 0 }))
        localStorage.setItem('cfb-story-intro-v1', 'seen')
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
      // Ordinary equal fixture; no purchase/account is seeded. The candidate
      // explicitly opts in on this host only; guests receive the private lane.
      if (!state.orbitalPurchaseLaneEnabled || state.orbitalPurchaseRuntime) throw new Error('Unexpected default lane state')
      state.units.length = 0
      state.money = 50000
      for (const factory of state.factories) if (factory.owner === 'player2' || factory.id === 'player2') factory.budget = 50000
      for (const owner of ['player1', 'player2']) {
        for (const type of ['constructionYard', 'powerPlant', 'oreRefinery', 'vehicleFactory', 'technologyResearchCenter', 'rocketLaunchBase', 'spaceshipFactory']) {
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
        grantPerkStars({ owner }, 12)
        for (const perk of ['tc.foundation', 'tc.orbit', 'tc.orbit.solar']) {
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
    const read = page => page.evaluate(async() => {
      const { readOwnOrbitalOrderView } = await import('/src/game/orbitalPurchaseRuntime.js')
      const state = window.gameState
      return { own: readOwnOrbitalOrderView(state), money: state.money, privateHost: Boolean(state.orbitalPurchaseRuntime),
        nominalMapCount: state.buildings.filter(building => building.type === 'civilianSolarArray').length }
    })
    const beforeHost = await read(host), beforeGuest = await read(guest)
    expect(beforeHost).toMatchObject({ own: { owner: 'player1', counts: { solar: 0 }, lastSequence: 0 }, money: 50000, privateHost: true })
    expect(beforeGuest).toMatchObject({ own: { owner: 'player2', counts: { solar: 0 }, lastSequence: 0 }, money: 50000, privateHost: false })
    expect(beforeGuest.own).not.toHaveProperty('accounts')
    expect(beforeGuest.own).not.toHaveProperty('wallet')
    const matchId = beforeHost.own.matchId
    expect(beforeGuest.own.matchId).toBe(matchId)
    await guest.evaluate(async({ matchId, type }) => {
      const { broadcastGameCommand } = await import('/src/network/commandBroadcast.js')
      const { COMMAND_TYPES } = await import('/src/network/commandTypes.js')
      broadcastGameCommand(COMMAND_TYPES.ORBITAL_PURCHASE, { owner: 'player1', matchId, action: 'enqueue', sequence: 1, type }, 'player1')
    }, { matchId, type })
    const request = (page, owner, sequence) => page.evaluate(async command => (await import('/src/network/gameCommandSync.js')).dispatchOrbitalPurchaseOrder(command),
      { owner, matchId, action: 'enqueue', sequence, type })
    expect(await request(guest, 'player2', 1)).toMatchObject({ code: 'requested' })
    await expect.poll(() => read(guest), { timeout: 20000 }).toMatchObject({ own: { counts: { solar: 1 }, lastSequence: 1 }, money: 48000, nominalMapCount: 0 })
    expect(await read(host)).toMatchObject({ own: { counts: { solar: 0 }, lastSequence: 0 }, money: 50000, nominalMapCount: 0 })
    expect(await request(host, 'player1', 1)).toMatchObject({ code: 'accepted', consumed: true })
    expect(await request(guest, 'player2', 1)).toMatchObject({ code: 'requested' }) // duplicated receipt, not another purchase
    await expect.poll(() => read(host), { timeout: 20000 }).toMatchObject({ own: { counts: { solar: 1 }, lastSequence: 1 }, money: 48000, nominalMapCount: 0 })
    expect(await read(guest)).toMatchObject({ own: { counts: { solar: 1 }, lastSequence: 1 }, money: 48000, nominalMapCount: 0 })
    await host.evaluate(() => { const state = window.gameState; state.simulationTime = Math.max(state.simulationTime, state.orbitalPurchaseRuntime.accounts.player2.returnReadyAt) })
    await expect.poll(() => read(guest)).toMatchObject({ own: { returnBlocked: false } })
    expect(await request(guest, 'player2', 2)).toMatchObject({ code: 'requested' })
    await expect.poll(() => read(guest), { timeout: 20000 }).toMatchObject({ own: { counts: { solar: 2 }, lastSequence: 2 }, money: 46400 })
    expect(await read(host)).toMatchObject({ own: { counts: { solar: 1 }, lastSequence: 1 }, money: 48000 })
  } finally {
    await Promise.all(contexts.map(context => context.close()))
  }
})
