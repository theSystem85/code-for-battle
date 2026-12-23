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
    await host.evaluate(async() => (await import('/src/config.js')).setOilTrailLifetime(17000))
    await expect.poll(() => guest.evaluate(async() => (await import('/src/config.js')).OIL_TRAIL_LIFETIME)).toBe(17000)
    await submit(ids.host, 25, 24)
    await host.waitForTimeout(600)
    expect(await host.evaluate(() => window.gameState.oilTrails.some(tile => tile.x === 25 && tile.y === 24))).toBe(false)
    // A land tile may carry flammable decoration. Exercise both overlays in
    // one host-authorized burst, on cells passable on both peers.
    const candidates = await guest.evaluate(() => {
      const cells = []
      for (let y = 20; y <= 28; y++) {
        for (let x = 28; x <= 36; x++) {
          const tile = window.gameState.mapGrid[y]?.[x]
          if (tile && !['water', 'rock'].includes(tile.type)) cells.push({ x, y })
        }
      }
      return cells
    })
    const points = await host.evaluate(async cells => {
      const { isFlammable } = await import('/src/game/fireSystem.js')
      const grid = window.gameState.mapGrid
      return [false, true].map(flag => cells.find(c => isFlammable(grid, c.x, c.y) === flag))
    }, candidates)
    expect(points.every(Boolean)).toBe(true)
    expect(await guest.evaluate(async({ id, points }) => {
      const { dispatchMapAction } = await import('/src/ui/mapActions/mapActionDispatch.js')
      const gs = window.gameState
      return dispatchMapAction({ action: 'flameCarpet', entityIds: [id],
        points: points.map(({ x, y }) => ({ x: x * 32 + 16, y: y * 32 + 16 })) },
      { units: gs.units, buildings: gs.buildings, commands: window.unitCommandsHandler, mapGrid: gs.mapGrid })
    }, { id: ids.guest, points })).toBe(true)
    for (const page of [host, guest]) {
      await expect.poll(() => page.evaluate(({ id, points: [land, fuel] }) => {
        const gs = window.gameState
        const mark = gs.oilTrails.find(t => t.x === land.x && t.y === land.y && t.kind === 'carpet')
        const fire = gs.mapGrid[fuel.y][fuel.x].fire
        return { ammo: gs.units.find(u => u.id === id)?.ammunition, duration: mark?.expiresAt - mark?.litAt,
          burning: Boolean(fire && gs.fires.includes(fire)), duplicate: gs.oilTrails.some(t => t.x === fuel.x && t.y === fuel.y) }
      }, { id: ids.guest, points })).toEqual({ ammo: 11, duration: expect.closeTo(20000, 7), burning: true, duplicate: false })
    }
    expect(await host.evaluate(id => window.gameState.units.find(u => u.id === id).flareCarpetReadyAt > window.gameState.simulationTime, ids.guest)).toBe(true)
  } finally { await Promise.all(contexts.map(context => context.close())) }
})
