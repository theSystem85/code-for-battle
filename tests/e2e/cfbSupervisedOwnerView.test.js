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

test('[E09655] supervised game commands require separate trusted permission and preserve real host/guest ownership @slow', async({ browser, baseURL }) => {
  test.skip(process.env.PLAYWRIGHT_MULTIPLAYER_MODE !== 'headless', 'Requires isolated local signaling')
  test.setTimeout(240000)
  const contexts = await Promise.all([0, 1].map(() => browser.newContext({ serviceWorkers: 'block' })))
  try {
    for (const context of contexts) {
      await context.route('**/*', route => new URL(route.request().url()).origin === baseURL ? route.continue() : route.abort())
      await context.addInitScript(installSupervisedConsent, { allowWrite: true })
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
    await guest.waitForFunction(() => window.gameState?.multiplayerSession?.status === 'connected' && window.gameState.humanPlayer === 'player2' && document.getElementById('loadingScreen')?.classList.contains('loading-screen--hidden'))
    const peers = []
    for (const page of [host, guest]) {
      const handle = createCfbMcpProtocol({ adapter: createSupervisedOwnerReader({ getPage: () => page, origin: baseURL, allowWrite: true }), supervised: true, allowWrite: true })
      await handle({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25' } })
      await handle({ jsonrpc: '2.0', method: 'notifications/initialized' })
      const call = async(name, args) => {
        const response = await handle({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name, arguments: args } })
        expect(response.error).toBeUndefined()
        return JSON.parse(response.result.content[0].text)
      }
      const action = args => call('own_game_action', args)
      expect(await action({ action: 'jump', x: 2, y: 3, requestId: 'withoutRead' })).toEqual({ error: 'WRITE_CONSENT_REQUIRED' })
      // A connected channel can become visible before its first authoritative
      // party-state snapshot. Never click before the actual owner can grant.
      await page.waitForFunction(() => {
        const state = window.gameState
        const party = state?.partyStates?.find(item => item.partyId === state.humanPlayer)
        return state?.gameInstanceId && party?.aiActive === false && typeof party.owner === 'string' && party.owner.length > 0 && party.owner !== 'AI'
      })
      await page.locator('#cfbSupervisedReadConsent').click()
      await expect(page.locator('#cfbSupervisedReadConsent')).toHaveText('Revoke MCP own-game read permission')
      await page.locator('#cfbSupervisedWriteConsent').evaluate(button => button.click())
      expect(await action({ action: 'jump', x: 2, y: 3, requestId: 'withoutWrite' })).toEqual({ error: 'WRITE_CONSENT_REQUIRED' })
      await page.locator('#cfbSupervisedWriteConsent').click()
      await expect(page.locator('#cfbSupervisedWriteConsent')).toHaveText('Revoke MCP own-game command permission')
      await page.waitForFunction(() => typeof window.__CFB_SUPERVISED_GAME_CALL__ === 'function')
      const buildings = await call('own_game_entities', { kind: 'building' })
      expect(buildings).toHaveProperty('rows')
      const yard = buildings.rows.find(row => row[2] === 'constructionYard')
      expect(yard?.[0]).toMatch(/^e[a-f0-9]{24}$/)
      expect(await action({ action: 'select', refs: [yard[0]], requestId: 'selectYard' })).toMatchObject({ ok: true, status: 'selected', count: 1 })
      expect(await action({ action: 'jump', x: yard[3], y: yard[4], requestId: 'jumpToYard' })).toMatchObject({ ok: true, status: 'camera_moved' })
      expect(await action({ action: 'scroll', dx: 2, dy: 2, requestId: 'scrollMap' })).toMatchObject({ ok: true })
      expect(await action({ action: 'scroll', dx: 2, dy: 2, requestId: 'scrollMap' })).toEqual({ error: 'DUPLICATE_REQUEST' })
      expect((await call('own_game_catalog', { section: 'tech' })).csv).toContain('powerPlant')
      expect((await call('own_game_catalog', { section: 'perks' })).rows.length).toBeGreaterThan(0)
      expect((await call('own_game_catalog', { section: 'production' })).rows.find(row => row[1] === 'powerPlant')?.[4]).toBeGreaterThan(0)
      expect((await call('own_game_catalog', { section: 'production' })).rows.find(row => row[1] === 'harvester')?.[4]).toBeGreaterThan(0)
      const beforeRejected = await call('own_context', {})
      expect(beforeRejected.buildings.rows.find(row => row[0] === 'vehicleFactory')).toBeDefined()
      expect(beforeRejected.production.rows.find(row => row[0] === 'harvester')?.[5]).toBeGreaterThan(0)
      expect(await action({ action: 'produce', kind: 'building', itemType: 'powerPlant', requestId: 'pausedBuild' })).toEqual({ error: 'GAME_PAUSED' })
      expect(await call('own_context', { sinceRevision: beforeRejected.revision })).toMatchObject({ mode: 'delta' })
      peers.push({ page, call, action, yard })
    }
    for (let i = 0; i < peers.length; i++) expect(await peers[i].action({ action: 'select', refs: [peers[1 - i].yard[0]], requestId: 'otherParty' })).toEqual({ error: 'UNKNOWN_ENTITY' })
    await host.locator('#pauseBtn').click()
    await guest.waitForFunction(() => window.gameState.gamePaused === false)
    const guestAction = peers[1].action
    expect(await guestAction({ action: 'produce', kind: 'building', itemType: 'powerPlant', requestId: 'queuePower' })).toMatchObject({ ok: true, status: 'queued' })
    expect(await guestAction({ action: 'produce', kind: 'building', itemType: 'powerPlant', requestId: 'queuePower' })).toEqual({ error: 'DUPLICATE_REQUEST' })
    await guest.waitForFunction(() => document.querySelector('.production-button[data-building-type="powerPlant"]')?.classList.contains('ready-for-placement'), null, { timeout: 90000 })
    const options = await peers[1].call('own_game_placement_options', { itemType: 'powerPlant', limit: 3 })
    expect(options).toMatchObject({ itemType: 'powerPlant', status: 'ready', columns: ['x', 'y'] })
    expect(options.rows.length).toBeGreaterThan(0)
    expect(options.rows.length).toBeLessThanOrEqual(3)
    if (options.nextOffset !== null) {
      const page = await peers[1].call('own_game_placement_options', { itemType: 'powerPlant', limit: 3, offset: options.nextOffset })
      expect(page.rows.every(row => !options.rows.some(first => first.join(',') === row.join(',')))).toBe(true)
    }
    expect(await peers[0].call('own_game_placement_options', { itemType: 'powerPlant' })).toMatchObject({ status: 'not_ready', rows: [] })
    expect(await guest.evaluate(async(rows) => {
      const { canPlaceBuilding } = await import('/src/buildings.js')
      const state = window.gameState
      return rows.every(([x, y]) => canPlaceBuilding('powerPlant', x, y, state.mapGrid, state.units, state.buildings, state.factories, state.humanPlayer))
    }, options.rows)).toBe(true)
    // Test-only discovery of a blocked position through the normal validator.
    const positions = await guest.evaluate(async() => {
      const { canPlaceBuilding } = await import('/src/buildings.js')
      const { isBuildingFootprintInBuildRange } = await import('/src/validation/buildingPlacement.js')
      let legal = null, blocked = null
      const state = window.gameState
      const yard = state.buildings.find(b => b.type === 'constructionYard' && b.owner === state.humanPlayer)
      for (let y = Math.max(0, yard.y - 5); y < yard.y + yard.height + 5; y++) {
        for (let x = Math.max(0, yard.x - 5); x < yard.x + yard.width + 5; x++) {
          if (canPlaceBuilding('powerPlant', x, y, state.mapGrid, state.units, state.buildings, state.factories, state.humanPlayer)) legal ||= { x, y }
          else if (isBuildingFootprintInBuildRange('powerPlant', x, y, state.buildings, state.factories, state.humanPlayer) && x + 3 < state.mapTilesX && y + 3 < state.mapTilesY) blocked ||= { x, y }
          if (legal && blocked) return { legal, blocked }
        }
      }
      return { legal, blocked }
    })
    const position = { x: options.rows[0][0], y: options.rows[0][1] }
    expect(position).not.toBeNull()
    expect(positions.blocked).not.toBeNull()
    expect(await guestAction({ action: 'place', itemType: 'powerPlant', ...positions.blocked, requestId: 'blockedPlacement' })).toEqual({ error: 'PLACEMENT_BLOCKED' })
    const placed = await guestAction({ action: 'place', itemType: 'powerPlant', ...position, requestId: 'placePower' })
    expect(placed).toMatchObject({ ok: true, status: 'submitted' })
    await host.waitForFunction(pos => window.gameState.buildings.some(b => b.owner === 'player2' && b.type === 'powerPlant' && b.x === pos.x && b.y === pos.y), position, { timeout: 30000 })
    // The guest's local placement ID is provisional until the host state arrives;
    // only a subsequent own entity projection supplies its current authoritative ref.
    expect(placed.ref).toBeUndefined()
    expect(await guestAction({ action: 'place', itemType: 'powerPlant', ...position, requestId: 'staleOption' })).toEqual({ error: 'BUILD_NOT_AVAILABLE' })
    const authorityId = await host.evaluate(pos => window.gameState.buildings.find(b => b.owner === 'player2' && b.type === 'powerPlant' && b.x === pos.x && b.y === pos.y)?.id, position)
    await guest.waitForFunction(id => window.gameState.buildings.some(b => b.id === id && b.owner === window.gameState.humanPlayer), authorityId, { timeout: 15000 })
    let placedRef
    await expect.poll(async() => {
      const current = await peers[1].call('own_game_entities', { kind: 'building' })
      placedRef = current.rows.find(row => row[2] === 'powerPlant' && row[3] === position.x && row[4] === position.y)?.[0]
      return placedRef
    }).toMatch(/^e[a-f0-9]{24}$/)
    expect(await peers[0].action({ action: 'sell', ref: placedRef, confirm: true, requestId: 'crossSell' })).toEqual({ error: 'UNKNOWN_ENTITY' })
    expect(await guestAction({ action: 'sell', ref: placedRef, confirm: true, requestId: 'sellPower' })).toMatchObject({ ok: true, status: 'submitted' })
    await host.waitForFunction(pos => !window.gameState.buildings.some(b => b.owner === 'player2' && b.type === 'powerPlant' && b.x === pos.x && b.y === pos.y && !b.isBeingSold), position, { timeout: 20000 })
    // Prepare ordinary own civilian test fixtures on the host's disposable game.
    // No fixture controls exist in MCP. Real commands below use the same validated paths.
    await host.evaluate(async() => {
      const { createUnit, updateUnitOccupancy } = await import('/src/units.js')
      const { createBuilding, placeBuilding } = await import('/src/buildings.js')
      const { adjustPerkStars } = await import('/src/perks/perkState.js')
      const { productionQueue } = await import('/src/productionQueue.js')
      const state = window.gameState
      const owner = state.humanPlayer
      for (let y = 24; y <= 38; y++) for (let x = 24; x <= 38; x++) {
        const tile = state.mapGrid[y][x]
        if (!tile.building) { tile.type = 'land'; tile.ore = 0; tile.noBuild = 0; state.occupancyMap[y][x] = 0 }
      }
      const addBuilding = (type, x, y) => {
        const b = createBuilding(type, x, y); b.owner = owner; b.constructionFinished = true
        state.buildings.push(b); placeBuilding(b, state.mapGrid, state.occupancyMap); return b
      }
      addBuilding('commandCenter', 24, 24)
      addBuilding('vehicleFactory', 24, 31)
      addBuilding('oreRefinery', 32, 24)
      const plant = addBuilding('powerPlant', 34, 33); plant.health = Math.round(plant.maxHealth * .7)
      const addUnit = (type, x, y) => {
        const entity = createUnit({ id: owner }, type, x, y)
        state.units.push(entity); updateUnitOccupancy(entity, -1, -1, state.occupancyMap); return entity
      }
      const tanker = addUnit('tankerTruck', 28, 27)
      const harvester = addUnit('harvester', 29, 28); harvester.gas = 0
      state.pendingButtonUpdate = true
      productionQueue.productionController.syncTechTreeWithBuildings()
      adjustPerkStars(owner, 5)
      window.__mcpWriteFixture = { tanker, harvester, plant }
    })
    const hostControl = peers[0]
    const entities = await hostControl.call('own_game_entities', {})
    const at = (type, x, y) => entities.rows.find(row => row[2] === type && row[3] === x && row[4] === y)?.[0]
    const tanker = at('tankerTruck', 28, 27), harvester = at('harvester', 29, 28), plant = at('powerPlant', 34, 33)
    expect([tanker, harvester, plant].every(Boolean)).toBe(true)
    expect(await hostControl.action({ action: 'serviceGroupArea', refs: [tanker], from: { x: 29, y: 28 }, to: { x: 29, y: 29 }, mode: 'refuel', requestId: 'serviceArea' })).toMatchObject({ ok: true, recipients: 1 })
    expect(await host.evaluate(() => {
      const { tanker, harvester } = window.__mcpWriteFixture
      return (tanker.utilityQueue?.targets || []).length > 0 || tanker.utilityQueue?.currentTargetId === harvester.id || harvester.gas > 0
    })).toBe(true)
    expect(await hostControl.action({ action: 'stop', refs: [tanker], requestId: 'stopTanker' })).toMatchObject({ ok: true, status: 'submitted' })
    expect(await hostControl.action({ action: 'move', refs: [tanker], x: 30, y: 28, requestId: 'moveTanker' })).toMatchObject({ ok: true, status: 'submitted' })
    expect(await hostControl.action({ action: 'path', refs: [tanker], points: [{ x: 30, y: 29 }, { x: 30, y: 30 }], requestId: 'pathTanker' })).toMatchObject({ ok: true, status: 'submitted' })
    expect(await host.evaluate(() => window.__mcpWriteFixture.tanker.commandQueue?.length || 0)).toBeGreaterThan(0)
    await host.evaluate(() => { window.__mcpWriteFixture.plant.lastAttackedTime = window.gameState.simulationTime })
    const beforeRepair = await hostControl.call('own_context', {})
    const originalRepair = beforeRepair.repairs.rows.find(row => row[1] === 'powerPlant' && row[2] === 34 && row[3] === 33)
    expect(originalRepair?.[6]).toBe('damaged')
    expect(await hostControl.action({ action: 'repair', ref: plant, requestId: 'repairPlant' })).toMatchObject({ ok: true, status: 'queued_cooldown', existing: false })
    expect(await hostControl.action({ action: 'repair', ref: plant, requestId: 'repeatRepairPlant' })).toMatchObject({ ok: true, status: 'queued_cooldown', existing: true })
    expect(await host.evaluate(() => window.gameState.buildingsAwaitingRepair.filter(item => item.building === window.__mcpWriteFixture.plant).length)).toBe(1)
    const repairDelta = await hostControl.call('own_context', { sinceRevision: beforeRepair.revision })
    expect(repairDelta.changes.repairs.changed.find(row => row[0] === originalRepair[0])?.[6]).toBe('queued_cooldown')
    await host.waitForTimeout(1100)
    expect(await hostControl.action({ action: 'purchasePerk', perkId: 'cc.base.start', requestId: 'purchasePerk' })).toMatchObject({ ok: true, status: 'purchased' })
    expect((await hostControl.call('own_game_catalog', { section: 'perks' })).rows.find(row => row[0] === 'cc.base.start')?.[2]).toBe(true)
    await expect.poll(async() => (await hostControl.call('own_game_catalog', { section: 'production' })).rows.some(row => row[1] === 'harvester' && row[2] && !row[3]), { timeout: 10000 }).toBe(true)
    expect(await hostControl.action({ action: 'produce', kind: 'unit', itemType: 'harvester', requestId: 'queueHarvester' })).toMatchObject({ ok: true, status: 'queued' })
    // Prepare distinct guest-owned ordinary fixtures on the host. The remote
    // guest must first receive these from the real authoritative snapshot.
    const guestFixture = await host.evaluate(async() => {
      const { createUnit, updateUnitOccupancy } = await import('/src/units.js')
      const { createBuilding, placeBuilding } = await import('/src/buildings.js')
      const { adjustPerkStars } = await import('/src/perks/perkState.js')
      const state = window.gameState
      const owner = 'player2'
      for (let y = 24; y <= 39; y++) for (let x = 40; x <= 56; x++) {
        const tile = state.mapGrid[y][x]
        if (!tile.building) { tile.type = 'land'; tile.ore = 0; tile.noBuild = 0; state.occupancyMap[y][x] = 0 }
      }
      const addBuilding = (type, x, y) => {
        const entity = createBuilding(type, x, y); entity.owner = owner; entity.constructionFinished = true
        state.buildings.push(entity); placeBuilding(entity, state.mapGrid, state.occupancyMap); return entity
      }
      addBuilding('commandCenter', 42, 24)
      addBuilding('vehicleWorkshop', 52, 29)
      addBuilding('vehicleFactory', 40, 35)
      addBuilding('oreRefinery', 53, 24)
      const power = addBuilding('powerPlant', 52, 35); power.health = Math.round(power.maxHealth * .7)
      const addUnit = (type, x, y) => {
        const entity = createUnit({ id: owner }, type, x, y)
        state.units.push(entity); updateUnitOccupancy(entity, -1, -1, state.occupancyMap); return entity
      }
      const helper = addUnit('tankerTruck', 46, 27)
      const cargo = addUnit('harvester', 49, 28); cargo.gas = 0; cargo.health = Math.round(cargo.maxHealth * .6)
      adjustPerkStars(owner, 5)
      window.__mcpGuestFixture = { helper, cargo, power, powerHealth: power.health }
      return { helper: helper.id, cargo: cargo.id, power: power.id }
    })
    await guest.waitForFunction(ids => window.gameState.units.some(u => u.id === ids.helper) && window.gameState.units.some(u => u.id === ids.cargo) && window.gameState.buildings.some(b => b.id === ids.power), guestFixture, { timeout: 30000 })
    const guestRows = (await peers[1].call('own_game_entities', {})).rows
    const guestHelper = guestRows.find(row => row[2] === 'tankerTruck')?.[0]
    const guestHarvester = guestRows.find(row => row[2] === 'harvester')?.[0]
    const guestPower = guestRows.find(row => row[2] === 'powerPlant' && row[3] === 52 && row[4] === 35)?.[0]
    expect([guestHelper, guestHarvester, guestPower].every(Boolean)).toBe(true)
    expect(await guestAction({ action: 'serviceGroup', refs: [guestHelper], targets: [guestHarvester], mode: 'refuel', requestId: 'guestService' })).toMatchObject({ ok: true, status: 'submitted' })
    await host.waitForFunction(() => { const { helper, cargo } = window.__mcpGuestFixture; return (helper.utilityQueue?.targets || []).length > 0 || helper.utilityQueue?.currentTargetId === cargo.id || cargo.gas > 0 })
    expect(await guestAction({ action: 'stop', refs: [guestHelper], requestId: 'guestStop' })).toMatchObject({ ok: true, status: 'submitted' })
    expect(await guestAction({ action: 'move', refs: [guestHelper], x: 47, y: 29, requestId: 'guestMove' })).toMatchObject({ ok: true, status: 'submitted' })
    await host.waitForFunction(() => { const unit = window.__mcpGuestFixture.helper; return unit.moveTarget?.x === 47 && unit.moveTarget?.y === 29 || unit.tileX === 47 && unit.tileY === 29 })
    expect(await guestAction({ action: 'path', refs: [guestHelper], points: [{ x: 47, y: 29 }, { x: 47, y: 30 }], requestId: 'guestPath' })).toMatchObject({ ok: true, status: 'submitted' })
    await host.waitForFunction(() => (window.__mcpGuestFixture.helper.commandQueue?.length || 0) > 0 || window.__mcpGuestFixture.helper.currentCommand?.type === 'move')
    expect(await guestAction({ action: 'repair', ref: guestHarvester, requestId: 'guestUnitRepair' })).toMatchObject({ ok: true, status: 'submitted' })
    await host.waitForFunction(() => window.__mcpGuestFixture.cargo.targetWorkshop?.type === 'vehicleWorkshop')
    await host.evaluate(() => { window.__mcpGuestFixture.power.lastAttackedTime = window.gameState.simulationTime })
    expect(await guestAction({ action: 'repair', ref: guestPower, requestId: 'guestBuildingRepair' })).toMatchObject({ ok: true, status: 'submitted' })
    await expect.poll(async() => (await peers[1].call('own_game_entities', { kind: 'building' })).rows.find(row => row[0] === guestPower)?.[8]).toBe('queued_cooldown')
    const guestRepairContext = await peers[1].call('own_context', {})
    expect(guestRepairContext.repairs.rows.find(row => row[1] === 'powerPlant' && row[2] === 52 && row[3] === 35)?.[6]).toBe('queued_cooldown')
    expect(guestRepairContext.repairs.rows.some(row => row[2] === 34 && row[3] === 33)).toBe(false)
    expect(await guestAction({ action: 'repair', ref: guestPower, requestId: 'repeatGuestRepair' })).toMatchObject({ ok: true, status: 'queued_cooldown', existing: true })
    await host.waitForFunction(() => {
      const { power, powerHealth } = window.__mcpGuestFixture
      return power.health > powerHealth || (window.gameState.buildingsUnderRepair || []).some(item => item.building === power) || (window.gameState.buildingsAwaitingRepair || []).some(item => item.building === power)
    })
    await host.waitForFunction(() => window.__mcpGuestFixture.power.health > window.__mcpGuestFixture.powerHealth)
    await expect.poll(async() => (await peers[1].call('own_game_entities', { kind: 'building' })).rows.find(row => row[0] === guestPower)?.[8], { timeout: 30000 }).toBe('finished')
    expect(await guestAction({ action: 'repair', ref: guestPower, requestId: 'finishedRepair' })).toEqual({ error: 'REPAIR_FULL_HEALTH' })
    await expect.poll(async() => (await hostControl.call('own_game_entities', { kind: 'building' })).rows.find(row => row[0] === plant)?.[8], { timeout: 30000 }).toBe('finished')
    await expect.poll(async() => (await peers[1].call('own_game_catalog', { section: 'perks' })).rows.find(row => row[0] === 'cc.base.start')?.[3]).toBe(true)
    expect(await guestAction({ action: 'purchasePerk', perkId: 'cc.base.start', requestId: 'guestPurchase' })).toMatchObject({ ok: true, status: 'submitted' })
    await host.waitForFunction(() => window.gameState.perks.owners.player2.owned.includes('cc.base.start'))
    const guestHarvesterCount = await host.evaluate(() => window.gameState.units.filter(unit => unit.owner === 'player2' && unit.type === 'harvester' && unit.health > 0).length)
    await expect.poll(async() => (await peers[1].call('own_game_catalog', { section: 'production' })).rows.some(row => row[1] === 'harvester' && row[2] && !row[3]), { timeout: 10000 }).toBe(true)
    // The preceding rapid commands deliberately exercise the rate budget. Let that
    // one-second window expire before testing a fully accepted batch.
    await guest.waitForTimeout(1100)
    const batch = { action: 'produce', kind: 'unit', itemType: 'harvester', count: 2, requestId: 'guestProduce' }
    expect(await guestAction(batch)).toMatchObject({ ok: true, status: 'queued', requested: 2, accepted: 2, reason: null })
    expect(await guestAction(batch)).toEqual({ error: 'DUPLICATE_REQUEST' })
    await host.waitForFunction(count => window.gameState.units.filter(unit => unit.owner === 'player2' && unit.type === 'harvester' && unit.health > 0).length >= count + 2, guestHarvesterCount, { timeout: 60000 })
    await guest.locator('#cfbSupervisedWriteConsent').click()
    expect(await guestAction({ action: 'jump', x: 2, y: 2, requestId: 'revokedWrite' })).toEqual({ error: 'WRITE_CONSENT_REQUIRED' })
    expect(await peers[1].call('own_context', {})).toMatchObject({ mode: 'initial' })
    await guest.locator('#cfbSupervisedWriteConsent').click()
    expect(await guestAction({ action: 'select', refs: [peers[1].yard[0]], requestId: 'oldHandle' })).toEqual({ error: 'UNKNOWN_ENTITY' })
  } finally {
    await Promise.all(contexts.map(context => context.close()))
  }
})

test('[E09630] existing owner notification history deltas, linked own losses and terminal receipt @slow', async({ browser, baseURL }) => {
  test.skip(process.env.PLAYWRIGHT_MULTIPLAYER_MODE !== 'headless', 'Requires isolated local signaling')
  const contexts = await Promise.all([0, 1].map(() => browser.newContext({ serviceWorkers: 'block' })))
  try {
    for (const context of contexts) {
      await context.route('**/*', route => new URL(route.request().url()).origin === baseURL ? route.continue() : route.abort())
      await context.addInitScript(installSupervisedConsent, { allowWrite: true })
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
    const readers = []
    for (const page of [host, guest]) {
      await page.locator('#cfbSupervisedReadConsent').click()
      await page.locator('#cfbSupervisedWriteConsent').click()
      readers.push(createSupervisedOwnerReader({ getPage: () => page, origin: baseURL, allowWrite: true }))
    }
    const [h, g] = readers
    const initialHost = await h.call('own_notifications')
    const initialGuest = await g.call('own_notifications')
    expect(initialHost.notifications.rows).toHaveLength(0)
    expect(initialGuest.notifications.rows).toHaveLength(0)
    // Invoke existing informational UI dispatchers on real fixture assets;
    // this exercises notification plumbing, not weapon behavior.
    await host.evaluate(async() => {
      const { handleAttackNotification } = await import('/src/game/attackNotifications.js')
      const { notifyBuildingFire } = await import('/src/ui/fireNotifications.js')
      const state = window.gameState
      const own = state.buildings.find(b => b.owner === 'player1' && b.type === 'constructionYard')
      const other = state.buildings.find(b => b.owner === 'player2' && b.type === 'constructionYard')
      handleAttackNotification(own, { owner: 'player2' }, 100000)
      handleAttackNotification(other, { owner: 'player1' }, 100000)
      notifyBuildingFire(state, state.mapGrid, own)
    })
    await expect.poll(async() => (await g.call('own_notifications')).notifications.rows.some(row => row[1] === 'assetDamage')).toBe(true)
    const hostDelta = await h.call('own_notifications', { sinceRevision: initialHost.revision })
    expect(hostDelta.changes.notifications.created.map(row => row[1])).toEqual(['baseUnderAttack', 'buildingFire'])
    const guestDelta = await g.call('own_notifications', { sinceRevision: initialGuest.revision })
    expect(guestDelta.changes.notifications.created.map(row => row[1])).toEqual(['assetDamage'])
    expect(guestDelta.changes.notifications.created[0][3]).toMatch(/^n[0-9a-f]{24}$/)
    expect(await g.call('own_notifications', { sinceRevision: guestDelta.revision })).toMatchObject({ changes: {} })
    expect(JSON.stringify(guestDelta)).not.toContain('Fixture Guest')
    await guest.locator('#cfbSupervisedReadConsent').click()
    await expect(g.call('own_notifications')).rejects.toMatchObject({ pilotCode: 'CONSENT_REQUIRED' })
    await guest.locator('#cfbSupervisedReadConsent').click()
    await guest.locator('#cfbSupervisedWriteConsent').click()
    expect(await g.call('own_notifications', { sinceRevision: guestDelta.revision })).toMatchObject({ mode: 'resync' })
    // Create a harmless service fixture on the real host, sync it to its owner,
    // then remove it through normal cleanup. No weapon simulation.
    const lossId = await host.evaluate(async() => {
      const { createUnit, updateUnitOccupancy } = await import('/src/units.js')
      const state = window.gameState
      const yard = state.buildings.find(b => b.owner === 'player2' && b.type === 'constructionYard')
      const unit = createUnit({ id: 'player2' }, 'harvester', yard.x + yard.width + 1, yard.y)
      state.units.push(unit)
      updateUnitOccupancy(unit, state.occupancyMap)
      return unit.id
    })
    await host.locator('#pauseBtn').click()
    await guest.waitForFunction(id => window.gameState.units.some(u => u.id === id && u.owner === 'player2'), lossId)
    await host.evaluate(id => { window.gameState.units.find(u => u.id === id).health = 0 }, lossId)
    await expect.poll(async() => (await g.call('own_notifications')).notifications.rows.some(row => row[1] === 'assetLost' && row[2] === 'harvester'), { timeout: 15000 }).toBe(true)
    const lost = (await g.call('own_notifications')).notifications.rows.find(row => row[1] === 'assetLost' && row[2] === 'harvester')
    expect(lost[3]).toMatch(/^n[0-9a-f]{24}$/)
    expect(lost[6]).toBe(true)
    expect((await h.call('own_notifications')).notifications.rows.some(row => row[1] === 'assetLost')).toBe(false)
    // Benign fixture state transition: remove the guest's sole construction
    // asset through the normal authoritative cleanup/game-end code.
    await host.evaluate(() => {
      const state = window.gameState
      for (const b of state.buildings) if (b.owner === 'player2') b.health = 0
      for (const f of state.factories || []) if (f.owner === 'player2' || f.id === 'player2') f.health = 0
    })
    await expect.poll(async() => (await g.call('session_status')).terminal, { timeout: 30000 }).toBe('defeat')
    expect(await g.call('session_status')).toMatchObject({ ready: false, connection: 'game_ended', terminal: 'defeat' })
    await expect(g.call('own_context')).rejects.toMatchObject({ pilotCode: 'SESSION_NOT_CURRENT' })
    await expect(g.call('own_game_action', { action: 'jump', x: 2, y: 3, requestId: 'afterEnd' })).rejects.toBeTruthy()
    // The safe final receipt survives manual revoke without enabling reads.
    await guest.locator('#cfbSupervisedReadConsent').click()
    expect(await g.call('session_status')).toMatchObject({ terminal: 'defeat', ready: false })
  } finally {
    await Promise.all(contexts.map(context => context.close()))
  }
})
