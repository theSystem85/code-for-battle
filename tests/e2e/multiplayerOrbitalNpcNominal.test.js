import { test, expect } from '@playwright/test'

// Transport-stage experiment only, deliberately off by default. This real
// player invite exercises the dedicated host command and owner snapshot before
// Nominal NPC orders, no operational effects or map objects.
test('[E13862] ordinary game loop spends existing NPC stars on eligible individual research and nominal purchase @slow', async({ browser, baseURL }) => {
  test.skip(process.env.PLAYWRIGHT_MULTIPLAYER_MODE !== 'headless', 'Requires isolated local signaling')
  const contexts = await Promise.all([0, 1].map(() => browser.newContext({ serviceWorkers: 'block' })))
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
    await host.goto(baseURL + '/?seed=4&size=64&players=3', { waitUntil: 'domcontentloaded' })
    await host.waitForFunction(() => window.gameState?.gameStarted === true && document.getElementById('loadingScreen')?.classList.contains('loading-screen--hidden'))
    if (!await host.evaluate(() => window.gameState.gamePaused)) await host.locator('#pauseBtn').click()
    await host.evaluate(async() => {
      const { createBuilding, placeBuilding } = await import('/src/buildings.js')
      const { grantPerkStars, applyPerkPurchase } = await import('/src/perks/perkState.js')
      const state = window.gameState
      // Ordinary equal fixture; no purchase/account is seeded, and the
      // classic NPC begins with no orbital perk.
      if (!state.orbitalPurchaseLaneEnabled || state.orbitalPurchaseRuntime) throw new Error('Unexpected default lane state')
      state.units.length = 0
      state.money = 50000
      for (const factory of state.factories) if (['player2','player3'].includes(factory.owner || factory.id)) factory.budget = 50000
      for (const owner of ['player1', 'player2', 'player3']) {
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
        if (owner === 'player3') continue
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
    const readNpc = () => host.evaluate(() => {
      const state = window.gameState
      const a = state.orbitalPurchaseRuntime.accounts.player3
      return { counts: a.counts, seq: a.lastSequence, active: a.active, queued: a.queue.length,
        noMapObjects: state.buildings.every(building => !['civilianSolarArray','civilianComputeStation','civilianEarthObservation','civilianBroadbandRelay'].includes(building.type)) }
    })
    // Existing ordinary facilities alone must not grant an unresearched entry.
    await host.waitForTimeout(1000)
    expect(await readNpc()).toMatchObject({ counts: { solar: 0, compute: 0, observation: 0, broadband: 0 }, seq: 0 })
    // Scenario stage: give the NPC only already earned research stars, not
    // any perk grant or purchase. The existing ordinary parent research and
    // the same real individual perk transaction must do all spending.
    await host.evaluate(async() => {
      const { grantPerkStars } = await import('/src/perks/perkState.js')
      grantPerkStars({ owner: 'player3' }, 11)
    })
    await expect.poll(() => host.evaluate(() => {
      const ledger = window.gameState.perks.owners.player3
      return { owned: ledger.owned, spent: ledger.spent, earned: ledger.earned }
    }), { timeout: 30000 }).toMatchObject({ owned: expect.arrayContaining(['tc.foundation', 'tc.orbit', 'tc.orbit.solar']), spent: 11, earned: 11 })
    // The genuine running host simulation should procure that one entry only.
    await expect.poll(readNpc, { timeout: 30000 }).toMatchObject({ counts: { solar: 1, compute: 0, observation: 0, broadband: 0 }, seq: 1, active: null, queued: 0, noMapObjects: true })
    const completed = await readNpc()
    await host.waitForTimeout(1500)
    expect(await readNpc()).toEqual(completed)
    const guestView = await guest.evaluate(() => ({ own: window.gameState.remoteOrbitalPurchaseView.view, authority: Boolean(window.gameState.orbitalPurchaseRuntime) }))
    expect(guestView).toMatchObject({ own: { owner: 'player2', counts: { solar: 0 } }, authority: false })
    expect(guestView.own).not.toHaveProperty('accounts')
  } finally { await Promise.all(contexts.map(context => context.close())) }
})
