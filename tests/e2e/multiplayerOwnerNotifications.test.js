import { test, expect } from '@playwright/test'

// Real private invite channels in isolated local signaling. The messages are
// existing neutral UI notifications, not a simulated attack or unit action.
test('[E09580] owner-specific informational notices reach only the intended multiplayer guest @slow', async({ browser, baseURL }) => {
  test.skip(process.env.CFB_OWNER_NOTIFICATIONS_LOCAL !== '1' && process.env.PLAYWRIGHT_MULTIPLAYER_MODE !== 'headless', 'Requires isolated local signaling service')
  const contexts = await Promise.all(Array.from({ length: 3 }, () => browser.newContext({ serviceWorkers: 'block' })))
  try {
    for (const context of contexts) {
      await context.route('**/*', route => new URL(route.request().url()).origin === baseURL ? route.continue() : route.abort())
      await context.addInitScript(() => {
        localStorage.setItem('rts_tutorial_settings', JSON.stringify({ showTutorial: false, speechEnabled: false }))
        localStorage.setItem('rts_tutorial_progress', JSON.stringify({ completed: true, stepIndex: 0 }))
        localStorage.setItem('cfb-story-intro-v1', 'seen')
      })
    }
    const [host, guestA, guestB] = await Promise.all(contexts.map(context => context.newPage()))
    await host.goto(baseURL + '/?seed=4&size=64&players=3', { waitUntil: 'domcontentloaded' })
    await host.waitForFunction(() => window.gameState?.gameStarted === true)
    await host.waitForFunction(() => document.getElementById('loadingScreen')?.classList.contains('loading-screen--hidden'))
    if (!await host.evaluate(() => window.gameState.gamePaused)) await host.locator('#pauseBtn').click()
    await host.locator('#multiplayerToggle').scrollIntoViewIfNeeded()
    if (await host.locator('#multiplayerToggle').getAttribute('aria-expanded') !== 'true') await host.locator('#multiplayerToggle').click()
    for (const [partyId, guest] of [['player2', guestA], ['player3', guestB]]) {
      await host.getByTestId(`multiplayer-invite-${partyId}`).click()
      const modal = host.locator('.multiplayer-qr-modal.visible')
      const invite = await modal.locator('.multiplayer-qr-modal__link-input').first().inputValue()
      await modal.locator('.multiplayer-qr-modal__close').click()
      await guest.goto(invite, { waitUntil: 'domcontentloaded' })
      await guest.locator('#remoteAliasInput').fill(`OwnerNotice-${partyId}`)
      await guest.locator('#remoteInviteSubmit').click()
      await guest.waitForFunction(id => window.gameState?.multiplayerSession?.status === 'connected' && window.gameState.humanPlayer === id, partyId)
      await host.waitForFunction(async id => {
        const { getActiveHostMonitor } = await import('/src/network/webrtcSession.js')
        return getActiveHostMonitor(id)?.activeSession?.dataChannel?.readyState === 'open'
      }, partyId)
    }
    const promotion = 'Harvester promoted to XP level 2'
    const repair = 'Repair paused: not enough money.'
    const warning = 'Harvester is under attack!'
    for (const page of [host, guestA, guestB]) {
      await page.evaluate(async() => (await import('/src/ui/notificationHistory.js')).toggleNotificationPanel(true))
      await expect(page.locator('.notif-history__msg').filter({ hasText: promotion })).toHaveCount(0)
      await expect(page.locator('.notif-history__msg').filter({ hasText: repair })).toHaveCount(0)
      await expect(page.locator('.notif-history__msg').filter({ hasText: warning })).toHaveCount(0)
    }
    const delivery = await host.evaluate(async() => {
      const { relayOwnerHarvesterWarning, relayOwnerNotification } = await import('/src/network/ownerNotifications.js')
      const state = window.gameState
      return [relayOwnerNotification(state, { type: 'harvester', owner: 'player2' }, 'harvesterPromotion', 2),
        relayOwnerNotification(state, { type: 'powerPlant', owner: 'player3', maxHealth: 200 }, 'repairFunds'),
        relayOwnerHarvesterWarning(state, { type: 'harvester', owner: 'player2' }, 1000, 60000),
        relayOwnerHarvesterWarning(state, { type: 'harvester', owner: 'player2' }, 1001, 60000)]
    })
    expect(delivery).toEqual([true, true, true, false])
    await expect(guestA.locator('.notif-history__msg').filter({ hasText: promotion })).toHaveCount(1)
    await expect(guestA.locator('.notif-history__msg').filter({ hasText: warning })).toHaveCount(1)
    await expect(guestB.locator('.notif-history__msg').filter({ hasText: repair })).toHaveCount(1)
    // Wait for both ordered channels to deliver their intended notices before
    // asserting that the other peer and local host did not receive them.
    await expect(guestA.locator('.notif-history__msg').filter({ hasText: repair })).toHaveCount(0)
    await expect(guestB.locator('.notif-history__msg').filter({ hasText: promotion })).toHaveCount(0)
    await expect(host.locator('.notif-history__msg').filter({ hasText: promotion })).toHaveCount(0)
    await expect(host.locator('.notif-history__msg').filter({ hasText: repair })).toHaveCount(0)
    await expect(guestB.locator('.notif-history__msg').filter({ hasText: warning })).toHaveCount(0)
    await expect(host.locator('.notif-history__msg').filter({ hasText: warning })).toHaveCount(0)
  } finally {
    await Promise.all(contexts.map(context => context.close()))
  }
})
