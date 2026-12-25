/* global window, document */
// Fixed, read-only browser projection. The transport never serializes a game
// state, game/party identifiers, connection credentials or raw notifications.
// This function is self-contained so Playwright can serialize the exact same
// implementation tested against synthetic states. No caller-supplied scripts.
export function readSupervisedOwnerView({ kind, state, selected, bindings, ui } = {}) {
  const page = globalThis.window
  const s = state || page?.gameState
  const binding = bindings || page?.__CFB_SUPERVISED_READ_CONSENT__ || null
  const selectedUnits = selected || page?.selectedUnitsRef || []
  const doc = page?.document
  const session = s?.multiplayerSession
  const allowedStatus = ['idle', 'pending', 'connecting', 'connected', 'disconnected', 'failed']
  const rawStatus = allowedStatus.includes(session?.status) ? session.status : 'unknown'
  const role = session?.localRole === 'client' && session?.isRemote === true ? 'guest'
    : session?.localRole === 'host' ? 'host' : 'unknown'
  const validParty = typeof s?.humanPlayer === 'string' && /^player[1-4]$/.test(s.humanPlayer)
  const ownParty = validParty ? s.partyStates?.find(party => party.partyId === s.humanPlayer) : null
  const own = Boolean(ownParty && ownParty.aiActive === false && ownParty.localAutomationEnabled !== true &&
    ownParty.llmControlled !== true && typeof ownParty.owner === 'string' && ownParty.owner.length > 0 && ownParty.owner !== 'AI')
  const loaded = ui?.ready === true || (!state && doc?.getElementById('loadingScreen')?.classList.contains('loading-screen--hidden'))
  const playable = Boolean(loaded && s?.gameStarted === true && !s.replayMode && !s.isSpectator && !s.localPlayerDefeated &&
    !s.gameOver && !s.mapEditMode && typeof s?.gameInstanceId === 'string' && s.gameInstanceId.length > 0 && own)
  const identityMatches = Boolean(binding && binding.instance === s?.gameInstanceId && binding.party === s?.humanPlayer && binding.role === role)
  const guestReady = role === 'guest' && rawStatus === 'connected'
  const hostReady = role === 'host'
  const authorized = playable && identityMatches && (guestReady || hostReady)
  // Aggregate only connection presence; no peer identity, network detail or
  // remote resource information. Host UI uses party presence bookkeeping.
  let connection = rawStatus
  if (role === 'host') {
    const active = s.partyStates?.some(party => party.partyId !== s.humanPlayer && party.aiActive === false &&
      party.lastConnectedAt != null && party.unresponsiveSince == null)
    const interrupted = s.partyStates?.some(party => party.partyId !== s.humanPlayer && party.unresponsiveSince != null)
    connection = active ? 'host_peer_present' : interrupted ? 'host_peer_interrupted' : 'host_waiting'
  }
  if (kind === 'session_status') {
    const receipt = !state ? page?.__CFB_OWN_TERMINAL_RECEIPT__ : null
    if (receipt && receipt.instance === s?.gameInstanceId && receipt.party === s?.humanPlayer && ['victory', 'defeat'].includes(receipt.outcome) && receipt.outcome === s.gameResult && !s.replayMode && !s.mapEditMode) {
      return { role: receipt.role, connection: 'game_ended', ready: false, paused: null, consent: 'not_current', rejoin: null, terminal: receipt.outcome, ...(receipt.statistics ? { statistics: receipt.statistics } : {}) }
    }
    if (identityMatches && !s.replayMode && !s.mapEditMode && (s.gameOver || s.localPlayerDefeated) && ['victory', 'defeat'].includes(s.gameResult)) {
      return { role: binding.role, connection: 'game_ended', ready: false, paused: null, consent: 'not_current', rejoin: null, terminal: s.gameResult }
    }
    if (!binding) return { role: null, connection: 'not_authorized', ready: false, paused: null, consent: 'required', rejoin: null }
    if (!identityMatches) connection = binding.role === 'guest' && ['disconnected', 'failed'].includes(rawStatus) ? rawStatus : 'session_changed'
    return { role: binding.role, connection, ready: authorized, paused: authorized ? s.gamePaused === true : null,
      consent: authorized ? 'granted' : 'not_current',
      rejoin: binding.role === 'guest' && !guestReady ? 'manual_rejoin' : null }
  }
  if (!authorized) return { error: binding ? 'SESSION_NOT_CURRENT' : 'CONSENT_REQUIRED' }
  if (kind === 'own_context') {
    // All values are the same already-authorized projections, sampled in this
    // synchronous evaluation. The internal grant nonce never enters an MCP response.
    if (typeof binding.contextGrant !== 'string' || !/^[a-f0-9-]{36}$/.test(binding.contextGrant)) return { error: 'SESSION_NOT_CURRENT' }
    const project = name => readSupervisedOwnerView({ kind: name, state, selected, bindings: binding, ui })
    const notices = !state && page?.__CFB_OWN_NOTIFICATIONS__?.()
    const repairs = !state && page?.__CFB_OWN_REPAIRS__?.()
    return { grant: binding.contextGrant, economy: project('own_economy'), production: project('own_production_status'), service: project('own_service_units'), ...(notices ? { notifications: notices } : {}), ...(repairs ? { repairs } : {}) }
  }
  const capCount = value => Number.isSafeInteger(value) ? Math.min(256, Math.max(0, value)) : null
  const value = n => Number.isFinite(n) ? Math.round(n) : null
  const civilian = ['harvester', 'tankerTruck', 'ambulance', 'fireEngine', 'rescueHelicopter']
  const ownUnits = Array.isArray(s.units) ? s.units.filter(u => u.owner === s.humanPlayer && u.health > 0) : []
  const ownBuildings = Array.isArray(s.buildings) ? s.buildings.filter(b => b.owner === s.humanPlayer && b.health > 0) : []
  if (kind === 'own_economy') {
    return { money: value(s.money), power: { available: value(s.playerPowerSupply), production: value(s.playerTotalPowerProduction),
      consumption: value(s.playerPowerConsumption) }, paused: s.gamePaused === true,
      civilianBuildings: Object.fromEntries(['constructionYard', 'powerPlant', 'oreRefinery', 'hospital', 'gasStation', 'vehicleFactory', 'vehicleWorkshop', 'fireDepartment'].map(type => [
        type, capCount(ownBuildings.filter(b => b.type === type).length)
      ])) }
  }
  if (kind === 'own_service_units') {
    const ids = new Set([...ownUnits, ...ownBuildings].filter(item => typeof item.id === 'string').map(item => item.id))
    const units = ownUnits.filter(u => civilian.includes(u.type))
    const visible = units.slice(0, 32).map(u => {
      const fuel = Number.isFinite(u.gas) && Number.isFinite(u.maxGas) && u.maxGas > 0
        ? Math.max(0, Math.min(100, Math.round(u.gas / u.maxGas * 100))) : null
      const queue = u.type === 'rescueHelicopter' ? u.rescueSupport?.queue : u.utilityQueue?.targets
      const mode = u.type === 'rescueHelicopter' ? 'crew' : ['heal', 'refuel', 'repair', 'extinguish'].includes(u.utilityQueue?.mode) ? u.utilityQueue.mode : null
      const ownQueue = mode && Array.isArray(queue) ? queue.filter(target => ids.has(typeof target === 'string' ? target : target?.id)).length : 0
      const current = u.type === 'rescueHelicopter' ? u.rescueSupport?.targetId : u.utilityQueue?.currentTargetId
      const x = Number.isSafeInteger(u.tileX) && u.tileX >= 0 && u.tileX < s.mapTilesX ? u.tileX : null
      const y = Number.isSafeInteger(u.tileY) && u.tileY >= 0 && u.tileY < s.mapTilesY ? u.tileY : null
      return { type: u.type, selected: selectedUnits.includes(u), tile: x === null || y === null ? null : { x, y },
        fuelPercent: fuel, service: { mode, queuedOwnRecipients: capCount(ownQueue), activeOwnRecipient: Boolean(mode && ids.has(current)) } }
    })
    return { count: capCount(units.length), truncated: units.length > visible.length, units: visible }
  }
  const notices = ui?.notices || [...(doc?.querySelectorAll('#notificationHistoryPanel.notif-history--open .notif-history__msg') || [])].map(el => el.textContent?.trim())
  const codes = Object.freeze({
    'Power Plant ready to place.': 'power_plant_ready',
    'Power Plant placement blocked.': 'power_plant_placement_blocked',
    'Power Plant constructed': 'power_plant_constructed',
    'Power Plant construction canceled': 'power_plant_canceled',
    'Ore Refinery ready to place.': 'ore_refinery_ready',
    'Ore Refinery constructed': 'ore_refinery_constructed',
    'Cannot build while game is paused. Press Start to begin.': 'paused',
    'Cannot construct building: Construction Yard required.': 'construction_yard_required',
    'Building production paused: not enough money.': 'insufficient_money',
    'Repair paused: not enough money.': 'repair_insufficient_money',
    'Harvester promoted to XP level 1': 'harvester_promotion_1',
    'Harvester promoted to XP level 2': 'harvester_promotion_2',
    'Harvester promoted to XP level 3': 'harvester_promotion_3'
  })
  const safeNotices = notices.map(text => Object.hasOwn(codes, text) ? codes[text] : null).filter(Boolean).slice(0, 12)
  if (kind === 'own_notifications' && !state && page?.__CFB_OWN_NOTIFICATIONS__) {
    const projected = page.__CFB_OWN_NOTIFICATIONS__()
    return projected ? { grant: binding.contextGrant, notifications: projected } : { error: 'SESSION_NOT_CURRENT' }
  }
  if (kind === 'own_notifications') return { panelOpen: ui?.panelOpen === true || Boolean(doc?.querySelector('#notificationHistoryPanel.notif-history--open')), notices: safeNotices }
  if (kind === 'own_production_status') {
    const types = ['powerPlant', 'oreRefinery', 'hospital', 'gasStation', 'vehicleFactory', 'vehicleWorkshop', 'fireDepartment',
      'harvester', 'tankerTruck', 'ambulance', 'fireEngine', 'rescueHelicopter', 'recoveryTank']
    const readButton = type => {
      if (ui?.buttons) return ui.buttons[type] || null
      const button = doc?.querySelector('.production-button[data-building-type="' + type + '"],.production-button[data-unit-type="' + type + '"]')
      if (!button) return null
      const count = cls => {
        const counter = button.querySelector(cls)
        return counter && page.getComputedStyle(counter).display !== 'none' ? Math.min(99, Math.max(0, Number(counter.textContent) || 0)) : 0
      }
      const costText = button.dataset.productionCost
      const cost = typeof costText === 'string' && /^\$?\s*[\d,]+$/.test(costText) ? Number(costText.replace(/[\s,$]/g, '')) : null
      return { unlocked: button.classList.contains('unlocked'), disabled: button.disabled || button.classList.contains('disabled'),
        active: button.classList.contains('active'), queued: count('.batch-counter'), ready: count('.ready-counter'), cost }
    }
    const items = types.map(type => {
      const b = readButton(type)
      if (!b) return { type, status: 'unavailable', reason: 'button_not_present', queued: null, ready: null, cost: null }
      const ready = capCount(b.ready)
      const queued = capCount(b.queued)
      const cost = Number.isFinite(b.cost) && b.cost >= 0 ? value(b.cost) : null
      const placementMode = s.buildingPlacementMode === true && s.currentBuildingType === type
      const reason = s.gamePaused === true ? 'paused' : !b.unlocked ? 'locked' : b.disabled && cost !== null && s.money < cost
        ? 'insufficient_money' : b.disabled ? 'disabled_ui' : null
      return { type, status: placementMode ? 'placement_preview' : ready > 0 ? 'ready_to_place' : b.active || queued > 0 ? 'queued' : reason ? 'unavailable' : 'available',
        reason, queued, ready, cost, lastVisibleFailure: type === 'powerPlant' && safeNotices[0] === 'power_plant_placement_blocked' ? 'power_plant_placement_blocked' : null }
    })
    return { items, evidence: 'own_ui_only', placementConfirmation: 'use_visible_notice_not_preview_color' }
  }
  if (kind === 'own_yard_viewport') {
    const yard = ownBuildings.find(item => item.type === 'constructionYard')
    return { yard: yard ? 'own_construction_yard' : 'not_found', tile: yard && Number.isSafeInteger(yard.x) && Number.isSafeInteger(yard.y) ? { x: yard.x, y: yard.y } : null }
  }
  return { error: 'LOCAL_UI_UNAVAILABLE' }
}

// Only a physical click in the dedicated browser can bind a particular game
// instance/role/party. Neither MCP nor app messages can grant this consent.
export function installSupervisedConsent({ allowWrite = false } = {}) {
  let binding = null
  let writeBinding = null
  if (allowWrite) Object.defineProperty(window, '__CFB_SUPERVISED_WRITE_CONSENT__', { get: () => writeBinding, configurable: false })
  Object.defineProperty(window, '__CFB_SUPERVISED_READ_CONSENT__', { get: () => binding, configurable: false })
  const mount = () => {
    const button = document.createElement('button')
    button.id = 'cfbSupervisedReadConsent'
    button.type = 'button'
    button.textContent = 'Allow MCP to read my own CFB game state'
    button.style.cssText = 'position:fixed;left:8px;top:8px;z-index:2147483647;padding:8px;background:#202632;color:white;max-width:320px;'
    button.addEventListener('click', event => {
      if (!event.isTrusted) return
      if (binding) {
        binding = null
        writeBinding = null
        const write = document.getElementById('cfbSupervisedWriteConsent')
        if (write) write.textContent = 'Allow MCP to command my own CFB game'
        button.textContent = 'Allow MCP to read my own CFB game state'
        return
      }
      const state = window.gameState
      const s = state?.multiplayerSession
      const role = s?.localRole === 'client' && s?.isRemote === true && s?.status === 'connected' ? 'guest'
        : s?.localRole === 'host' ? 'host' : null
      const party = state?.partyStates?.find(item => item.partyId === state.humanPlayer)
      if (!role || !state?.gameStarted || !document.getElementById('loadingScreen')?.classList.contains('loading-screen--hidden') || state.replayMode || state.isSpectator || state.localPlayerDefeated || state.gameOver || state.mapEditMode ||
          typeof state.gameInstanceId !== 'string' || !/^player[1-4]$/.test(state.humanPlayer) || !party || party.aiActive !== false ||
          party.localAutomationEnabled === true || party.llmControlled === true || typeof party.owner !== 'string' || !party.owner.length || party.owner === 'AI') {
        button.textContent = 'Join or start your own game first, then click to allow'
        return
      }
      if (typeof globalThis.crypto?.randomUUID !== 'function') return
      binding = Object.freeze({ instance: state.gameInstanceId, party: state.humanPlayer, role, contextGrant: globalThis.crypto.randomUUID() })
      button.textContent = 'Revoke MCP own-game read permission'
    })
    document.body.append(button)
    if (allowWrite) {
      const write = document.createElement('button')
      write.id = 'cfbSupervisedWriteConsent'
      write.type = 'button'
      write.textContent = 'Allow MCP to command my own CFB game'
      write.style.cssText = 'position:fixed;left:8px;top:48px;z-index:2147483647;padding:8px;background:#743625;color:white;max-width:320px;'
      const reconsider = () => {
        const state = window.gameState
        const session = state?.multiplayerSession
        const role = session?.localRole === 'client' && session?.isRemote === true && session?.status === 'connected' ? 'guest' : session?.localRole === 'host' ? 'host' : null
        const party = state?.partyStates?.find(item => item.partyId === state.humanPlayer)
        return Boolean(binding && state.gameInstanceId === binding.instance && state.humanPlayer === binding.party && role === binding.role && state.gameStarted &&
          document.getElementById('loadingScreen')?.classList.contains('loading-screen--hidden') && !state.replayMode && !state.isSpectator && !state.localPlayerDefeated && !state.gameOver && !state.mapEditMode &&
          party?.aiActive === false && party.localAutomationEnabled !== true && party.llmControlled !== true && typeof party.owner === 'string' && party.owner.length > 0 && party.owner !== 'AI')
      }
      const revoke = () => { writeBinding = null; write.textContent = 'Allow MCP to command my own CFB game' }
      write.addEventListener('click', event => {
        if (!event.isTrusted) return
        if (writeBinding) { revoke(); return }
        if (!reconsider()) { write.textContent = 'Join your game and grant read access first'; return }
        writeBinding = Object.freeze({ ...binding, readGrant: binding.contextGrant, contextGrant: globalThis.crypto.randomUUID() })
        write.textContent = 'Revoke MCP own-game command permission'
      })
      globalThis.setInterval(() => { if (writeBinding && !reconsider()) revoke() }, 200)
      document.body.append(write)
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount, { once: true })
  else mount()
}
