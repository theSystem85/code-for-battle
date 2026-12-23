import { createCfbMcpProtocol } from '../../scripts/mcp/cfbProtocol.mjs'
import { createSupervisedOwnerReader } from '../../scripts/mcp/cfbSupervisedOwnerPilot.mjs'
import { test, expect } from '@playwright/test'
import { installSupervisedConsent, readSupervisedOwnerView } from '../../scripts/mcp/cfbSupervisedOwnerView.mjs'

test('[E09380] supervised read consent binds an actual local host or guest and excludes other-party data @slow', async({ browser, baseURL }) => {
  test.skip(process.env.PLAYWRIGHT_MULTIPLAYER_MODE !== 'headless', 'Requires isolated local signaling')
  const contexts = await Promise.all([0, 1].map(() => browser.newContext({ serviceWorkers: 'block' })))
  try {
    for (const context of contexts) {
      await context.route('**/*', route => new URL(route.request().url()).origin === baseURL ? route.continue() : route.abort())
      await context.addInitScript(installSupervisedConsent)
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
    await host.locator('#multiplayerToggle').scrollIntoViewIfNeeded()
    if (await host.locator('#multiplayerToggle').getAttribute('aria-expanded') !== 'true') await host.locator('#multiplayerToggle').click()
    await host.getByTestId('multiplayer-invite-player2').click()
    const modal = host.locator('.multiplayer-qr-modal.visible')
    const invite = await modal.locator('.multiplayer-qr-modal__link-input').first().inputValue()
    await modal.locator('.multiplayer-qr-modal__close').click()
    await guest.goto(invite, { waitUntil: 'domcontentloaded' })
    await guest.locator('#remoteAliasInput').fill('Fixture Guest')
    await guest.locator('#remoteInviteSubmit').click()
    await guest.waitForFunction(() => window.gameState?.multiplayerSession?.status === 'connected' && window.gameState.humanPlayer === 'player2' &&
      document.getElementById('loadingScreen')?.classList.contains('loading-screen--hidden'))
    for (const [page, role] of [[host, 'host'], [guest, 'guest']]) {
      const read = kind => page.evaluate(readSupervisedOwnerView, { kind })
      const protocol = createCfbMcpProtocol({ adapter: createSupervisedOwnerReader({ getPage: () => page, origin: baseURL }), supervised: true })
      await protocol({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25' } })
      await protocol({ jsonrpc: '2.0', method: 'notifications/initialized' })
      const compact = async args => JSON.parse((await protocol({ jsonrpc: '2.0', id: 2,
        method: 'tools/call', params: { name: 'own_context', arguments: args } })).result.content[0].text)
      expect(await compact({})).toEqual({ error: 'CONSENT_REQUIRED' })
      expect(await read('own_economy')).toEqual({ error: 'CONSENT_REQUIRED' })
      // Programmatic page clicks cannot grant the permission.
      await page.locator('#cfbSupervisedReadConsent').evaluate(button => button.click())
      expect(await read('own_economy')).toEqual({ error: 'CONSENT_REQUIRED' })
      // Trusted browser input represents the explicit owner action in this fixture.
      await page.locator('#cfbSupervisedReadConsent').click()
      expect(await read('session_status')).toMatchObject({ role, ready: true, consent: 'granted' })
      const expectedOwn = await page.evaluate(() => {
        const s = window.gameState
        const yards = s.buildings.filter(b => b.owner === s.humanPlayer && b.type === 'constructionYard' && b.health > 0)
        return { money: Math.round(s.money), yards: yards.length }
      })
      expect(await read('own_economy')).toMatchObject({ money: expectedOwn.money, civilianBuildings: { constructionYard: expectedOwn.yards } })
      expect(expectedOwn.yards).toBe(1)
      expect(await read('own_yard_viewport')).toMatchObject({ yard: 'own_construction_yard' })
      const projection = await read('own_service_units')
      expect(projection.units.every(unit => !Object.hasOwn(unit, 'id') && !Object.hasOwn(unit, 'owner'))).toBe(true)
      expect(JSON.stringify(await read('session_status'))).not.toContain('Fixture Guest')
      const snapshot = await compact({})
      expect(snapshot.mode).toBe('initial')
      expect(snapshot.economy.rows[0][1]).toBe(expectedOwn.money)
      expect(snapshot.buildings.rows).toContainEqual(['constructionYard', expectedOwn.yards])
      expect(JSON.stringify(snapshot)).not.toContain('Fixture Guest')
      expect(JSON.stringify(snapshot)).not.toContain('grant')
      const next = await compact({ sinceRevision: snapshot.revision })
      expect(next).toMatchObject({ mode: 'delta', fromRevision: snapshot.revision })
      // Ordinary isolated host UI causes a real multiplayer-visible state
      // change. The guest observes it through its own consented read path.
      await host.locator('#pauseBtn').click()
      await page.waitForFunction(() => window.gameState.gamePaused === false)
      const running = await compact({ sinceRevision: next.revision })
      expect(running).toMatchObject({ mode: 'delta', fromRevision: next.revision })
      expect(running.changes.economy.changed[0][5]).toBe(false)
      await host.locator('#pauseBtn').click()
      await page.waitForFunction(() => window.gameState.gamePaused === true)
      await page.locator('#cfbSupervisedReadConsent').click()
      expect(await read('own_economy')).toEqual({ error: 'CONSENT_REQUIRED' })
      expect(await compact({ sinceRevision: snapshot.revision })).toEqual({ error: 'CONSENT_REQUIRED' })
      await page.locator('#cfbSupervisedReadConsent').click()
      expect(await compact({ sinceRevision: snapshot.revision })).toMatchObject({ mode: 'resync' })
      await page.locator('#cfbSupervisedReadConsent').click()
    }
  } finally {
    await Promise.all(contexts.map(context => context.close()))
  }
})
