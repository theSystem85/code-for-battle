import { expect, test } from '@playwright/test'
import { prepareRegressionScenario } from './helpers/regressionScenario.js'

test('[E09593] actual local host authorizes guest Flame Carpet and replicates virtual markers', { tag: ['@slow'] }, async({ browser, baseURL }) => {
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
    await prepareRegressionScenario(host, 419, 64, 60000)
    const ids = await host.evaluate(() => {
      const { unit, human, enemy } = window.__regression
      const hostUnit = unit('flareTank', human, 24, 24)
      const guestUnit = unit('flareTank', enemy, 32, 24)
      return { host: hostUnit.id, guest: guestUnit.id }
    })
    await host.locator('#multiplayerToggle').scrollIntoViewIfNeeded()
    if (await host.locator('#multiplayerToggle').getAttribute('aria-expanded') !== 'true') await host.locator('#multiplayerToggle').click()
    await host.getByTestId('multiplayer-invite-player2').click()
    const modal = host.locator('.multiplayer-qr-modal.visible')
    const invite = await modal.locator('.multiplayer-qr-modal__link-input').first().inputValue()
    await modal.locator('.multiplayer-qr-modal__close').click()
    await guest.goto(invite, { waitUntil: 'domcontentloaded' })
    await guest.locator('#remoteAliasInput').fill('Fixture Guest')
    await guest.locator('#remoteInviteSubmit').click()
    await guest.waitForFunction(unitId => window.gameState?.multiplayerSession?.status === 'connected' &&
      window.gameState.humanPlayer === 'player2' && window.gameState.units.some(unit => unit.id === unitId), ids.guest)
    if (await host.evaluate(() => window.gameState.gamePaused)) await host.locator('#pauseBtn').click()
    const submit = (id, x, y) => guest.evaluate(async({ id, x, y }) => {
      const { dispatchMapAction } = await import('/src/ui/mapActions/mapActionDispatch.js')
      const gs = window.gameState
      return dispatchMapAction({ action: 'flameCarpet', entityIds: [id], points: [{ x: x * 32 + 16, y: y * 32 + 16 }] },
        { units: gs.units, buildings: gs.buildings, commands: window.unitCommandsHandler, mapGrid: gs.mapGrid })
    }, { id, x, y })
    await submit(ids.host, 25, 24)
    await host.waitForTimeout(600)
    expect(await host.evaluate(() => window.gameState.oilTrails.some(tile => tile.x === 25 && tile.y === 24))).toBe(false)
    // The test arena is a host-local edit; select a nearby tile that the guest
    // sees as land in the original seeded map, so snapshot restore is exercised
    // on identical passable terrain.
    const dest = await guest.evaluate(() => {
      for (let x = 33; x <= 36; x++) {
        const tile = window.gameState.mapGrid[24]?.[x]
        if (tile && !['water', 'rock'].includes(tile.type)) return { x, y: 24 }
      }
      return null
    })
    expect(dest).not.toBeNull()
    expect(await submit(ids.guest, dest.x, dest.y)).toBe(true)
    const has = page => page.evaluate(({ x, y }) => ({
      found: window.gameState.oilTrails.some(tile => tile.x === x && tile.y === y && tile.kind === 'carpet'),
      duration: window.gameState.oilTrails.find(tile => tile.x === x && tile.y === y && tile.kind === 'carpet')?.expiresAt - window.gameState.oilTrails.find(tile => tile.x === x && tile.y === y && tile.kind === 'carpet')?.litAt,
      terrain: window.gameState.mapGrid[y]?.[x]?.type,
      markers: window.gameState.oilTrails.map(tile => [tile.x, tile.y, tile.kind])
    }), dest)
    await expect.poll(() => has(host)).toMatchObject({ found: true, duration: 20000 })
    await expect.poll(() => has(guest)).toMatchObject({ found: true, duration: 20000 })
    expect(await host.evaluate(id => window.gameState.units.find(u => u.id === id).flareCarpetReadyAt > window.gameState.simulationTime, ids.guest)).toBe(true)
  } finally { await Promise.all(contexts.map(context => context.close())) }
})
