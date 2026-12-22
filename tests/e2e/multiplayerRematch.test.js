import { test, expect } from '@playwright/test'

// Uses the dedicated local signaling server. No combat or automated game actions.
test('[E09228] connected guests accept or leave a host map regeneration @slow', async({ browser, baseURL }) => {
  test.skip(process.env.CFB_REMATCH_LOCAL !== '1' && process.env.PLAYWRIGHT_MULTIPLAYER_MODE !== 'headless', 'Requires isolated local signaling service')
  const hostContext = await browser.newContext({ serviceWorkers: 'block' })
  const guestContext = await browser.newContext({ serviceWorkers: 'block' })
  try {
    for (const context of [hostContext, guestContext]) {
      await context.route('**/*', route => new URL(route.request().url()).origin === baseURL ? route.continue() : route.abort())
      await context.addInitScript(() => {
        localStorage.setItem('rts_tutorial_settings', JSON.stringify({ showTutorial: false, speechEnabled: false }))
        localStorage.setItem('rts_tutorial_progress', JSON.stringify({ completed: true, stepIndex: 0 }))
        localStorage.setItem('cfb-story-intro-v1', 'seen')
      })
    }
    const host = await hostContext.newPage()
    const guest = await guestContext.newPage()
    host.on('console', msg => { if (msg.type() === 'error' || msg.type() === 'warning' || msg.text().startsWith('[Round]')) console.error('Host console:', msg.text().slice(0, 180)) })
    guest.on('console', msg => { if (msg.type() === 'error' || msg.type() === 'warning' || msg.text().startsWith('[Round]')) console.error('Guest console:', msg.text().slice(0, 180)) })
    host.on('pageerror', error => console.error('Host page:', error.message))
    guest.on('pageerror', error => console.error('Guest page:', error.message))
    await host.goto(baseURL + '/?seed=4&size=32&players=2', { waitUntil: 'domcontentloaded' })
    await host.waitForFunction(() => window.gameState?.gameStarted === true)
    await host.waitForFunction(() => document.getElementById('loadingScreen')?.classList.contains('loading-screen--hidden'))
    console.log('Host ready')
    if (!await host.evaluate(() => window.gameState.gamePaused)) await host.locator('#pauseBtn').click()
    await host.locator('#multiplayerToggle').scrollIntoViewIfNeeded()
    if (await host.locator('#multiplayerToggle').getAttribute('aria-expanded') !== 'true') await host.locator('#multiplayerToggle').click()
    await host.getByTestId('multiplayer-invite-player2').click()
    const modal = host.locator('.multiplayer-qr-modal.visible')
    const invite = await modal.locator('.multiplayer-qr-modal__link-input').first().inputValue()
    await modal.locator('.multiplayer-qr-modal__close').click()
    await guest.goto(invite, { waitUntil: 'domcontentloaded' })
    await guest.locator('#remoteAliasInput').fill('RematchGuest')
    await guest.locator('#remoteInviteSubmit').click()
    await guest.waitForFunction(() => window.gameState?.multiplayerSession?.status === 'connected')
    console.log('Guest connected')
    await host.waitForFunction(() => window.gameState?.multiplayerSession?.status === 'connected')
    const partyId = await guest.evaluate(() => window.gameState.humanPlayer)
    const joinedAt = await guest.evaluate(() => window.gameState.multiplayerSession.connectedAt)
    await host.locator('#mapSettingsToggle').scrollIntoViewIfNeeded()
    if (await host.locator('#mapSettingsToggle').getAttribute('aria-expanded') !== 'true') await host.locator('#mapSettingsToggle').click()
    await host.locator('#mapSeed').fill('12')
    await host.locator('#mapWidthTiles').fill('40')
    await host.locator('#mapHeightTiles').fill('40')
    await host.locator('#mapSettingsApplyBtn').click()
    const prompt = guest.getByRole('dialog', { name: 'New multiplayer round' })
    await expect(prompt).toBeVisible()
    console.log('Round prompt visible')
    expect(await host.evaluate(() => window.gameState.gamePaused)).toBe(true)
    await prompt.getByRole('button', { name: 'OK' }).click()
    const newRound = () => window.gameState?.mapTilesX === 40 && String(window.gameState.mapSeed) === '12' && window.gameState.gamePaused === false
    try { await host.waitForFunction(newRound, null, { timeout: 40000 }) } catch (error) {
      console.error('Host state', await host.evaluate(() => ({ size: window.gameState.mapTilesX, seed: window.gameState.mapSeed, paused: window.gameState.gamePaused, time: window.gameState.gameTime })))
      console.error('Guest state', await guest.evaluate(() => ({ size: window.gameState.mapTilesX, seed: window.gameState.mapSeed, paused: window.gameState.gamePaused, time: window.gameState.gameTime })))
      throw error
    }
    await guest.waitForFunction(newRound, null, { timeout: 60000 })
    expect(await guest.evaluate(() => window.gameState.humanPlayer)).toBe(partyId)
    expect(await guest.evaluate(() => window.gameState.multiplayerSession.status)).toBe('connected')
    expect(await guest.evaluate(() => window.gameState.multiplayerSession.connectedAt)).toBe(joinedAt)
    await host.locator('#restartBtn').click()
    await expect(prompt).toBeVisible()
    await prompt.getByRole('button', { name: 'Leave' }).click()
    await guest.waitForFunction(() => !window.gameState.multiplayerSession.isRemote)
    await host.waitForFunction(() => window.gameState.gamePaused === false)
  } finally {
    await guestContext.close()
    await hostContext.close()
  }
})
