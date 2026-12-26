import { test, expect } from '@playwright/test'

// Dedicated orbital card test, still explicitly gated on the isolated host.
// All orders below use the ordinary Buildings-sidebar pointer entry point.
test('[E13861] real host and guest orbital cards queue, pause, refund and complete all nominal entries @slow', async({ browser, baseURL }) => {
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
      // The production route must activate without explicit test opt-in.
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
    const card = (page, type) => page.locator(`[data-building-type="${type}"]`)
    // Regression: private ledger and perk state may arrive before the old
    // event-driven sidebar cache. Do not lose an otherwise valid card.
    await guest.evaluate(() => {
      for (const type of ['civilianSolarArray', 'civilianEarthObservation', 'civilianComputeStation', 'civilianBroadbandRelay']) window.gameState.availableBuildingTypes.delete(type)
      window.gameState.pendingButtonUpdate = true
    })
    for (const page of [host, guest]) {
      await page.evaluate(() => window.gameInstance.productionController.activateTab('buildings'))
      await expect(card(page, type)).toBeVisible()
      await expect(card(page, type)).not.toHaveClass(/disabled/)
      await expect(card(page, type).locator('.building-power')).toContainText('Orbital orders')
    }
    const clickHalf = async(page, type, upper = true) => {
      const button = card(page, type)
      await button.scrollIntoViewIfNeeded()
      const box = await button.boundingBox()
      if (!box) throw new Error('No visible orbital card')
      await page.mouse.click(box.x + box.width / 2, box.y + box.height * (upper ? 0.25 : 0.75))
    }
    const readProgress = page => card(page, 'civilianEarthObservation').locator('.production-progress').evaluate(element => parseFloat(element.style.width) || 0)
    await clickHalf(guest, 'civilianEarthObservation')
    await expect.poll(() => readProgress(guest), { timeout: 10000 }).toBeGreaterThan(1)
    await expect(card(guest, 'civilianEarthObservation')).toHaveClass(/active/)
    await clickHalf(guest, 'civilianEarthObservation', false)
    await expect(card(guest, 'civilianEarthObservation')).toHaveClass(/paused/)
    const frozen = await readProgress(guest)
    const afterPause = await read(guest)
    expect(frozen).toBeGreaterThan(0)
    expect(frozen).toBeLessThan(100)
    expect(afterPause.money).toBeLessThan(50000)
    await guest.waitForTimeout(500)
    expect(await readProgress(guest)).toBeCloseTo(frozen, 3)
    expect((await read(guest)).money).toBe(afterPause.money)
    await clickHalf(guest, 'civilianEarthObservation', false)
    await expect.poll(() => read(guest), { timeout: 12000 }).toMatchObject({ own: { active: null, paused: false, counts: { observation: 0 }, queue: [] }, money: 50000 })
    await expect(card(guest, 'civilianEarthObservation')).not.toHaveClass(/active|paused/)
    await clickHalf(host, type)
    await expect.poll(() => read(host)).toMatchObject({ own: { counts: { solar: 1 } }, money: 48000 })
    expect((await read(guest)).own.counts.solar).toBe(0)
    const finishGuestReturn = async() => {
      await host.evaluate(() => {
        const state = window.gameState
        state.simulationTime = Math.max(state.simulationTime, state.orbitalPurchaseRuntime.accounts.player2.returnReadyAt)
      })
    }
    for (const [payload, category, balance] of [
      [type, 'solar', 48000], ['civilianComputeStation', 'compute', 46000],
      ['civilianBroadbandRelay', 'broadband', 44000], ['civilianEarthObservation', 'observation', 34000]
    ]) {
      await expect(card(guest, payload)).not.toHaveClass(/disabled/)
      await clickHalf(guest, payload)
      await expect.poll(() => read(guest), { timeout: 20000 }).toMatchObject({ own: { counts: { [category]: 1 } }, money: balance, nominalMapCount: 0 })
      await expect(card(guest, payload)).toHaveClass(/disabled/)
      await finishGuestReturn()
      await expect(card(guest, payload)).not.toHaveClass(/disabled/)
    }
    await expect(card(guest, type).locator('.building-cost')).toHaveText('$1600')
    await expect(card(guest, type).locator('.building-power')).toContainText('1 owned')
    await expect(card(guest, 'civilianEarthObservation').locator('.building-cost')).toHaveText('$10000')
    expect(await read(host)).toMatchObject({ own: { counts: { solar: 1, compute: 0, observation: 0, broadband: 0 } }, money: 48000, nominalMapCount: 0 })
    expect(await read(guest)).toMatchObject({ own: { counts: { solar: 1, compute: 1, observation: 1, broadband: 1 } }, money: 34000, privateHost: false, nominalMapCount: 0 })
    // Ordinary supported host removal/reinvite, not hosted secure resume.
    await clickHalf(guest, 'civilianEarthObservation')
    await expect.poll(() => readProgress(guest), { timeout: 10000 }).toBeGreaterThan(1)
    await clickHalf(guest, 'civilianEarthObservation', false)
    await expect(card(guest, 'civilianEarthObservation')).toHaveClass(/paused/)
    const pending = await read(guest)
    expect(pending.money).toBeLessThan(34000)
    if (!await host.evaluate(() => window.gameState.gamePaused)) await host.locator('#pauseBtn').click()
    await host.locator('#multiplayerToggle').scrollIntoViewIfNeeded()
    if (await host.locator('#multiplayerToggle').getAttribute('aria-expanded') !== 'true') await host.locator('#multiplayerToggle').click()
    await host.getByTestId('multiplayer-kick-player2').click()
    await expect(host.getByTestId('multiplayer-invite-player2')).toBeVisible()
    await host.getByTestId('multiplayer-invite-player2').click()
    const nextInvite = await modal.locator('.multiplayer-qr-modal__link-input').first().inputValue()
    expect(nextInvite).not.toBe(invite)
    await modal.locator('.multiplayer-qr-modal__close').click()
    await guest.close() // close retired page before using the fresh invitation
    const rejoined = await contexts[1].newPage()
    await rejoined.goto(nextInvite, { waitUntil: 'domcontentloaded' })
    await rejoined.locator('#remoteAliasInput').fill('Rejoined Orbital Fixture')
    await rejoined.locator('#remoteInviteSubmit').click()
    await rejoined.waitForFunction(() => window.gameState?.multiplayerSession?.status === 'connected' && window.gameState.humanPlayer === 'player2' &&
      document.getElementById('loadingScreen')?.classList.contains('loading-screen--hidden') && Boolean(window.gameState.remoteOrbitalPurchaseView))
    await host.waitForFunction(async() => (await import('/src/network/webrtcSession.js')).getActiveHostMonitor('player2')?.activeSession?.dataChannel?.readyState === 'open')
    if (await host.evaluate(() => window.gameState.gamePaused)) await host.locator('#pauseBtn').click()
    await rejoined.evaluate(() => window.gameInstance.productionController.activateTab('buildings'))
    await expect.poll(() => read(rejoined)).toMatchObject({ own: pending.own, money: pending.money, privateHost: false })
    await expect(card(rejoined, 'civilianEarthObservation')).toHaveClass(/paused/)
    await rejoined.bringToFront()
    const rejoinCard = card(rejoined, 'civilianEarthObservation')
    const dims = await rejoinCard.boundingBox()
    await rejoinCard.click({ position: { x: dims.width / 2, y: dims.height * 0.75 } })
    await expect.poll(() => read(rejoined)).toMatchObject({ own: { counts: { solar: 1, compute: 1, observation: 1, broadband: 1 }, active: null, paused: false }, money: 34000, privateHost: false })
    const afterRejoin = await read(rejoined)
    expect(afterRejoin.own.lastSequence).toBe(pending.own.lastSequence + 1)
    // Retransmission of the accepted cancellation must not refund twice, and
    // must not expose another account. The genuine UI action above is required.
    await rejoined.evaluate(async({ owner, matchId, lastSequence, itemSequence }) => {
      const { dispatchOrbitalPurchaseOrder } = await import('/src/network/gameCommandSync.js')
      dispatchOrbitalPurchaseOrder({ owner, matchId, action: 'cancel', sequence: lastSequence, itemSequence })
    }, { owner: pending.own.owner, matchId: pending.own.matchId, lastSequence: afterRejoin.own.lastSequence, itemSequence: pending.own.active.sequence })
    await rejoined.waitForTimeout(500)
    expect(await read(rejoined)).toEqual(afterRejoin)
    expect(await read(host)).toMatchObject({ own: { counts: { solar: 1, compute: 0, observation: 0, broadband: 0 } }, money: 48000 })
  } finally {
    await Promise.all(contexts.map(context => context.close()))
  }
})
