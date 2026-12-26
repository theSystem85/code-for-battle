import { test, expect } from '@playwright/test'

// Transport-stage experiment only, deliberately off by default. This real
// player invite exercises the dedicated host command and owner snapshot before
// Nominal NPC orders, no operational effects or map objects.
test('[E13863] single-player NPC ledger keeps the human queue independent then promotes on ordinary invite @slow', async({ browser, baseURL }) => {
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
    await host.goto(baseURL + '/?seed=4&size=64&players=2', { waitUntil: 'domcontentloaded' })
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
      for (const factory of state.factories) if ((factory.owner || factory.id) === 'player2') factory.budget = 50000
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
        if (owner === 'player2') continue
        grantPerkStars({ owner }, 12)
        for (const perk of ['tc.foundation', 'tc.orbit', 'tc.orbit.solar']) {
          if (!applyPerkPurchase(owner, perk).ok) throw new Error(`Fixture research failed: ${owner} ${perk}`)
        }
      }
    })
    // Normal single-player: both parties use their existing ordinary
    // facilities, but the NPC starts with no research or orbital account.
    if (await host.evaluate(() => window.gameState.gamePaused)) await host.locator('#pauseBtn').click()
    await host.waitForTimeout(1000)
    expect(await host.evaluate(() => window.gameState.orbitalPurchaseRuntime)).toBeNull()
    await host.evaluate(async() => {
      const { grantPerkStars } = await import('/src/perks/perkState.js')
      grantPerkStars({ owner: 'player2' }, 11)
    })
    const readHost = () => host.evaluate(async() => {
      const { getCivilianOrbitalOwnedCounts, getCivilianOrbitalBuildBlock } = await import('/src/game/civilianOrbitalPayloads.js')
      const { readDedicatedOrbitalView } = await import('/src/game/orbitalOrderView.js')
      const state = window.gameState, runtime = state.orbitalPurchaseRuntime
      return { npcOnly: runtime?.npcOnly === true, own: readDedicatedOrbitalView(state), humanHoldings: getCivilianOrbitalOwnedCounts(state), blocked: getCivilianOrbitalBuildBlock(state), money: state.money,
        npc: runtime?.accounts?.player2 ? { counts: runtime.accounts.player2.counts, seq: runtime.accounts.player2.lastSequence } : null }
    })
    await expect.poll(readHost, { timeout: 30000 }).toMatchObject({ npcOnly: true, own: null, blocked: null, humanHoldings: { solar: 0 }, money: 50000 })
    await host.evaluate(() => window.gameInstance.productionController.activateTab('buildings'))
    const humanCard = host.locator('[data-building-type="civilianSolarArray"]')
    await expect(humanCard).toBeVisible()
    await expect(humanCard).not.toHaveClass(/disabled/)
    await expect(humanCard.locator('.building-power')).not.toContainText('Orbital orders')
    await humanCard.click()
    await expect.poll(readHost, { timeout: 30000 }).toMatchObject({ npcOnly: true, own: null, humanHoldings: { solar: 1 }, money: 48000, npc: { counts: { solar: 1 }, seq: 1 } })
    // Ordinary invite takes over this same faction; no NPC-account reset and
    // no recharging the human's completed local order on lane promotion.
    await host.locator('#multiplayerToggle').scrollIntoViewIfNeeded()
    if (await host.locator('#multiplayerToggle').getAttribute('aria-expanded') !== 'true') await host.locator('#multiplayerToggle').click()
    await host.getByTestId('multiplayer-invite-player2').click()
    const modal = host.locator('.multiplayer-qr-modal.visible')
    const invite = await modal.locator('.multiplayer-qr-modal__link-input').first().inputValue()
    await modal.locator('.multiplayer-qr-modal__close').click()
    await guest.goto(invite, { waitUntil: 'domcontentloaded' })
    await guest.locator('#remoteAliasInput').fill('Orbital Takeover Fixture')
    await guest.locator('#remoteInviteSubmit').click()
    await guest.waitForFunction(() => window.gameState?.multiplayerSession?.status === 'connected' && window.gameState.humanPlayer === 'player2' && document.getElementById('loadingScreen')?.classList.contains('loading-screen--hidden'))
    await host.waitForFunction(async() => (await import('/src/network/webrtcSession.js')).getActiveHostMonitor('player2')?.activeSession?.dataChannel?.readyState === 'open')
    if (await host.evaluate(() => window.gameState.gamePaused)) await host.locator('#pauseBtn').click()
    await expect.poll(readHost).toMatchObject({ npcOnly: false, own: { owner: 'player1', counts: { solar: 1 }, lastSequence: 0 }, money: 48000, npc: { counts: { solar: 1 }, seq: 1 } })
    await guest.waitForFunction(() => Boolean(window.gameState.remoteOrbitalPurchaseView))
    const readGuest = () => guest.evaluate(() => ({ own: window.gameState.remoteOrbitalPurchaseView.view, money: window.gameState.money, authority: Boolean(window.gameState.orbitalPurchaseRuntime) }))
    const before = await readGuest()
    expect(before).toMatchObject({ own: { owner: 'player2', counts: { solar: 1 }, lastSequence: 1 }, authority: false })
    expect(before.own).not.toHaveProperty('accounts')
    await guest.evaluate(() => window.gameInstance.productionController.activateTab('buildings'))
    const guestCard = guest.locator('[data-building-type="civilianSolarArray"]')
    await expect(guestCard).toBeVisible()
    await expect(guestCard).toHaveClass(/disabled/)
    await host.evaluate(() => { const state = window.gameState; state.simulationTime = Math.max(state.simulationTime, state.orbitalPurchaseRuntime.accounts.player2.returnReadyAt) })
    await expect(guestCard).not.toHaveClass(/disabled/)
    await expect(guestCard.locator('.building-cost')).toHaveText('$1600')
    await guestCard.click()
    await expect.poll(readGuest, { timeout: 15000 }).toMatchObject({ own: { counts: { solar: 2 }, lastSequence: 2 }, money: before.money - 1600, authority: false })
    expect(await readHost()).toMatchObject({ own: { counts: { solar: 1 } }, money: 48000 })
  } finally { await Promise.all(contexts.map(context => context.close())) }
})
