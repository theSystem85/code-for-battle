import { test, expect } from '@playwright/test'

// Real host/guest WebRTC with isolated local signaling and ordinary research.
// A forged message is sent on the actual guest channel; a subsequent genuine
// purchase from the guest's own Research Perks UI proves ordered delivery.
test('[E13846] guest research purchase is bound to the invited party @slow', async({ browser, baseURL }) => {
  test.skip(process.env.PLAYWRIGHT_MULTIPLAYER_MODE !== 'headless', 'Requires isolated local signaling')
  const contexts = await Promise.all([0, 1].map(() => browser.newContext({ serviceWorkers: 'block' })))
  const perk = 'tc.foundation'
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
      const { grantPerkStars } = await import('/src/perks/perkState.js')
      const state = window.gameState
      // Ordinary isolated fixture: actual completed research centers and equal
      // stars. No purchase is preseeded; the test uses real UI/transport.
      for (const owner of ['player1', 'player2']) {
        let building = null
        for (let y = 8; y < 52 && !building; y++) {
          for (let x = 8; x < 52; x++) {
            const candidate = createBuilding('technologyResearchCenter', x, y)
            const free = Array.from({ length: candidate.height }, (_, dy) => Array.from({ length: candidate.width }, (_, dx) => {
              const tile = state.mapGrid[y + dy]?.[x + dx]
              return tile?.type === 'land' && !tile.building && !tile.seedCrystal && !tile.impassable
            })).flat().every(Boolean)
            if (!free) continue
            candidate.owner = owner
            candidate.constructionFinished = true
            state.buildings.push(candidate)
            placeBuilding(candidate, state.mapGrid)
            building = candidate
            break
          }
        }
        if (!building) throw new Error('No fixture location for the Research Center')
        grantPerkStars({ owner }, 5)
      }
    })
    await host.locator('#multiplayerToggle').scrollIntoViewIfNeeded()
    if (await host.locator('#multiplayerToggle').getAttribute('aria-expanded') !== 'true') await host.locator('#multiplayerToggle').click()
    await host.getByTestId('multiplayer-invite-player2').click()
    const modal = host.locator('.multiplayer-qr-modal.visible')
    const invite = await modal.locator('.multiplayer-qr-modal__link-input').first().inputValue()
    await modal.locator('.multiplayer-qr-modal__close').click()
    await guest.goto(invite, { waitUntil: 'domcontentloaded' })
    await guest.locator('#remoteAliasInput').fill('Research Fixture Guest')
    await guest.locator('#remoteInviteSubmit').click()
    await guest.waitForFunction(() => window.gameState?.multiplayerSession?.status === 'connected' && window.gameState.humanPlayer === 'player2' &&
      document.getElementById('loadingScreen')?.classList.contains('loading-screen--hidden') &&
      window.gameState.buildings.some(building => building.type === 'technologyResearchCenter' && building.owner === 'player2'))
    await host.waitForFunction(async() => (await import('/src/network/webrtcSession.js')).getActiveHostMonitor('player2')?.activeSession?.dataChannel?.readyState === 'open')
    const read = page => page.evaluate(async() => {
      const { getPerkLedger } = await import('/src/perks/perkState.js')
      return { host: getPerkLedger('player1'), guest: getPerkLedger('player2') }
    })
    for (const page of [host, guest]) await expect.poll(() => read(page)).toMatchObject({ host: { spent: 0, available: 5 }, guest: { spent: 0, available: 5 } })

    await guest.evaluate(async() => {
      const { broadcastGameCommand } = await import('/src/network/commandBroadcast.js')
      const { COMMAND_TYPES } = await import('/src/network/commandTypes.js')
      // Sender's actual session is player2; both claimed IDs lie consistently.
      broadcastGameCommand(COMMAND_TYPES.PERK_PURCHASE, { actorId: 'player1', perkId: 'tc.foundation', expectedCost: 2 }, 'player1')
    })
    const purchaseViaUi = async page => {
      await page.evaluate(async id => (await import('/src/ui/perks/perkTree.js')).openPerkTree('research', id), perk)
      const node = page.locator(`[data-perk-id="${perk}"]`)
      await expect(node).toBeVisible()
      await expect(node).not.toHaveClass(/is-owned/)
      await node.locator('.perk-node__badge').hover()
      await page.mouse.down()
      await expect(node).toHaveClass(/is-owned/, { timeout: 10000 })
      await page.mouse.up()
      await page.getByRole('button', { name: 'Close perk tree' }).click()
    }
    await purchaseViaUi(guest)
    // The own purchase is delivered after the forged one on the same ordered
    // channel. Only the authenticated guest may have spent the two stars.
    for (const page of [host, guest]) await expect.poll(() => read(page)).toMatchObject({ host: { spent: 0, owned: [] }, guest: { spent: 2, owned: [perk] } })
    await purchaseViaUi(host)
    for (const page of [host, guest]) await expect.poll(() => read(page)).toMatchObject({ host: { spent: 2, owned: [perk] }, guest: { spent: 2, owned: [perk] } })
  } finally {
    await Promise.all(contexts.map(context => context.close()))
  }
})
