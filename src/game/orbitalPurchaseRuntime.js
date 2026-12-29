import { gridProductionRate } from '../production/timing.js'
import { getCivilianReceiverGridFeed } from './civilianReceiver.js'
// Candidate host adapter for a symmetric, dedicated abstract orbital order
// lane. All four entries remain nominal game purchases. No runtime entry
// points are wired to this adapter yet; current multiplayer gate stays intact.
import { createOrbitalPurchaseAccount, restoreOrbitalPurchaseAccount, applyOrbitalPurchaseCommand,
  advanceOrbitalPurchases, projectOrbitalPurchaseAccount, chooseNominalOrbitalOrder, chooseNominalOrbitalResearch } from './orbitalPurchaseAuthority.js'
import { ORBITAL_RETURN_SEQUENCE_MS } from './orbitalReturnTiming.js'
import { isCivilianOrbitalPayloadType } from './civilianOrbitalPayloads.js'
import { effectiveBuildingGridPower } from './buildingPowerDisconnect.js'
import { gameState } from '../gameState.js'
import { applyPerkPurchase } from '../perks/perkState.js'
import { buildingData } from '../data/buildingData.js'
import { ordinaryOrbitalLaneSupported, sameOrbitalOrderDisplay } from './orbitalOrderView.js'
import { isMultiplayerActive } from '../pwa/liveUpdate.js'
import { observeOwnGuestOrbitalCompletion, resetGuestOrbitalLaunchObservation } from './guestOrbitalLaunchPresentation.js'

const SCOPE = 'orbitalPurchaseRuntimeV1'
const FIELD = 'orbitalPurchaseRuntime'
const validOwner = owner => typeof owner === 'string' && /^player[1-4]$/.test(owner)
const validMatch = id => typeof id === 'string' && id.length > 0 && id.length <= 160
const validTick = tick => Number.isSafeInteger(tick) && tick >= -1
const validBalance = balance => Number.isFinite(balance) && balance >= 0 && balance <= Number.MAX_SAFE_INTEGER
const hostRole = state => Boolean(state) && (!state.multiplayerSession || state.multiplayerSession.localRole === 'host' ||
  (state.multiplayerSession.localRole == null && !state.multiplayerSession.isRemote))
const ownerFor = factory => factory?.owner || factory?.id
const partyFor = (state, owner) => state?.partyStates?.find(party => party.partyId === owner)
const EMPTY_EVENTS = Object.freeze([])

// A connected match that started as local may contain ordinary, partly-paid
// orbital orders. Never switch their lane implicitly: they can settle or be
// explicitly cancelled/refunded by the existing queue before migration.
export function hasLegacyOrbitalOrders(queue) {
  return isCivilianOrbitalPayloadType(queue?.currentBuilding?.type) ||
    ['buildingItems', 'completedBuildings'].some(key => Array.isArray(queue?.[key]) &&
      queue[key].some(item => isCivilianOrbitalPayloadType(item?.type)))
}

/** Activate symmetrically for every party on a host, or fail closed. */
export function activateOrbitalPurchaseRuntime(state, legacyQueue) {
  if (!ordinaryOrbitalLaneSupported() || !state || !hostRole(state) || state.replayMode || state.mapEditMode || state.isSpectator ||
    state.gameStarted !== true || state.gameOver || !validOwner(state.humanPlayer)) return 'unavailable'
  if (state[FIELD]?.scope === SCOPE) return state[FIELD].npcOnly ? 'npc-only' : 'active'
  if (!isMultiplayerActive(state) || !validMatch(state.gameInstanceId) || !Array.isArray(state.partyStates)) return 'unavailable'
  if (!legacyQueue || hasLegacyOrbitalOrders(legacyQueue)) return 'legacy-orders'
  const parties = [...new Set(state.partyStates.map(party => party.partyId).filter(validOwner))].sort()
  if (!parties.includes(state.humanPlayer) || parties.length < 2) return 'unavailable'
  const accounts = {}
  for (const owner of parties) {
    const account = createOrbitalPurchaseAccount(state.gameInstanceId, owner, owner === state.humanPlayer ? state.civilianOrbitalHoldings : null)
    if (!account) return 'unavailable'
    accounts[owner] = account
  }
  state[FIELD] = { scope: SCOPE, matchId: state.gameInstanceId, tick: -1, accounts }
  return 'active'
}

/** Single-player NPC ledger only. The human's former Buildings lane stays
 * authoritative and is never represented by an active nominal account here.
 * Do not allocate a runtime until an actual classic NPC can afford a first
 * purchase or the exact eligible research that makes it possible.
 */
export function activateNpcOnlyOrbitalPurchaseRuntime(state, factories) {
  if (!ordinaryOrbitalLaneSupported() || !state || !hostRole(state) || state.replayMode || state.mapEditMode || state.isSpectator ||
    state.gameStarted !== true || state.gamePaused || state.gameOver || !validOwner(state.humanPlayer) ||
    isMultiplayerActive(state) || !validMatch(state.gameInstanceId) || !Array.isArray(state.partyStates)) return 'unavailable'
  if (state[FIELD]?.scope === SCOPE) return 'active'
  const matchId = state.gameInstanceId
  let eligible = false
  for (const party of state.partyStates) {
    const owner = party.partyId
    if (!validOwner(owner) || owner === state.humanPlayer || party.owner !== 'AI' || party.aiActive !== true || party.localAutomationEnabled || party.llmControlled) continue
    if (!state.perks?.owners?.[owner]?.owned?.includes('tc.orbit')) continue
    const walletRef = ownerWallet(state, factories, owner)
    if (!walletRef || walletRef.entity.currentlyBuilding) continue
    const account = createOrbitalPurchaseAccount(matchId, owner), candidateRuntime = { matchId, tick: -1 }
    const world = context(state, candidateRuntime, factories, owner)
    if (chooseNominalOrbitalOrder(account, walletRef.wallet, world) || chooseNominalOrbitalResearch(account, walletRef.wallet, world)) { eligible = true; break }
  }
  if (!eligible) return 'unavailable'
  const accounts = {}
  const owners = state.partyStates.map(party => party.partyId).filter(validOwner).sort()
  if (!owners.includes(state.humanPlayer) || owners.length < 2) return 'unavailable'
  for (const owner of owners) accounts[owner] = createOrbitalPurchaseAccount(matchId, owner)
  state[FIELD] = { scope: SCOPE, matchId, tick: -1, accounts, npcOnly: true }
  return 'active'
}

/** An NPC-only runtime must never have recorded a human order. */
export function hasPristineNpcOnlyHumanAccount(runtime, owner) {
  if (!runtime?.npcOnly) return true
  const account = runtime.accounts?.[owner]
  return Boolean(account && account.lastSequence === 0 && account.lastTick === -1 && !account.paused && !account.active && account.queue.length === 0 &&
    account.counts.solar === 0 && account.counts.compute === 0 && account.counts.observation === 0 && account.counts.broadband === 0)
}

function buildPromotedRuntime(state, legacyQueue) {
  const runtime = state?.[FIELD]
  if (runtime?.scope !== SCOPE || !runtime.npcOnly || !validOwner(state.humanPlayer) || !legacyQueue || hasLegacyOrbitalOrders(legacyQueue) ||
    !hasPristineNpcOnlyHumanAccount(runtime, state.humanPlayer)) return null
  const humanAccount = createOrbitalPurchaseAccount(runtime.matchId, state.humanPlayer, state.civilianOrbitalHoldings)
  if (!humanAccount) return null
  // Existing NPC queues, counts, paid amounts, sequences and shared tick are
  // retained. Only the now-shared human account receives real legacy counts.
  return { scope: SCOPE, matchId: runtime.matchId, tick: runtime.tick, accounts: { ...runtime.accounts, [state.humanPlayer]: humanAccount } }
}

export function promoteNpcOnlyOrbitalPurchaseRuntime(state, legacyQueue) {
  if (!ordinaryOrbitalLaneSupported() || !hostRole(state) || state.replayMode || !isMultiplayerActive(state) || state.mapEditMode || state.isSpectator || state.gameOver) return false
  const promoted = buildPromotedRuntime(state, legacyQueue)
  if (!promoted) return false
  state[FIELD] = promoted
  return true
}

export function applyRecordedOrbitalLanePromotion(state, legacyQueue, recordedRuntime) {
  if (!ordinaryOrbitalLaneSupported() || !hostRole(state) || state.replayMode !== true) return false
  const promoted = buildPromotedRuntime(state, legacyQueue)
  const recorded = restoreOrbitalPurchaseRuntime(recordedRuntime)
  if (!promoted || !recorded || recorded.npcOnly || JSON.stringify(restoreOrbitalPurchaseRuntime(promoted)) !== JSON.stringify(recorded)) return false
  state[FIELD] = promoted
  return true
}

/** Serialized host-only state. Ordinary wallet storage remains canonical. */
export function serializeOrbitalPurchaseRuntime(state) {
  if (!hostRole(state) || !state?.[FIELD]) return null
  return restoreOrbitalPurchaseRuntime(state[FIELD])
}

/** Validate every account before installing a restored host runtime. */
export function restoreOrbitalPurchaseRuntime(value) {
  if (value?.scope !== SCOPE || (value.npcOnly !== undefined && value.npcOnly !== true) || !validMatch(value.matchId) || !validTick(value.tick) ||
    !value.accounts || typeof value.accounts !== 'object' || Array.isArray(value.accounts)) return null
  const owners = Object.keys(value.accounts).sort()
  if (!owners.length || owners.length > 4 || owners.some(owner => !validOwner(owner))) return null
  const accounts = {}
  for (const owner of owners) {
    const restored = restoreOrbitalPurchaseAccount(value.accounts[owner], value.matchId, owner)
    if (!restored || restored.lastTick > value.tick) return null
    accounts[owner] = restored
  }
  return { scope: SCOPE, matchId: value.matchId, tick: value.tick, accounts, ...(value.npcOnly ? { npcOnly: true } : {}) }
}

/** A new match discards old authority; a reconnect does not. */
export function resetOrbitalPurchaseRuntime(state) {
  if (!state) return
  state[FIELD] = null
  state.remoteOrbitalPurchaseView = null
  resetGuestOrbitalLaunchObservation(state)
  state.orbitalPurchaseLaneEnabled = ordinaryOrbitalLaneSupported()
}

// Same wallet identity as existing multiplayer party-money snapshots and
// ordinary placement charging. Never introduce a second currency account.
function ownerWallet(state, factories, owner) {
  const entity = owner === state.humanPlayer ? state : (factories || []).find(factory => ownerFor(factory) === owner)
  const key = owner === state.humanPlayer ? 'money' : 'budget'
  if (!entity || !validBalance(entity[key])) return null
  return { entity, key, wallet: { owner, balance: entity[key] } }
}

// Mirror the ordinary construction speed penalty from existing owner power
// bookkeeping, using that owner's own generation/consumption only. This is
// read-only game economy data, not a change to the power-grid implementation.
export function orbitalOwnerPowerModifier(state, factories, owner) {
  let production = 0
  let consumption = 0
  for (const factory of factories || []) {
    if (factory.owner === owner && factory.health > 0 && !factory.powerDisconnected) production += buildingData.constructionYard.power
  }
  for (const building of state.buildings || []) {
    if (building.owner !== owner) continue
    const power = effectiveBuildingGridPower(building)
    if (power > 0) production += power
    else if (power < 0) consumption -= power
  }
  return gridProductionRate(production + getCivilianReceiverGridFeed(state, owner, state.buildings), consumption)
}

function context(state, runtime, factories, owner, needsDuration = false) {
  return { authoritative: hostRole(state), matchId: runtime.matchId, tick: runtime.tick, simulationTime: state.simulationTime,
    gameStarted: state.gameStarted, gamePaused: state.gamePaused, gameOver: state.gameOver,
    mapEditMode: state.mapEditMode, isSpectator: state.isSpectator, partyStates: state.partyStates,
    defeatedPlayers: state.defeatedPlayers, buildings: state.buildings, perks: state.perks,
    // Separate orbital lane, equally available to every faction; never consult
    // or mutate a browser's unauthoritative ordinary Buildings queue.
    buildingLaneAvailableByOwner: { [owner]: true },
    powerModifierByOwner: needsDuration ? { [owner]: orbitalOwnerPowerModifier(state, factories, owner) } : {} }
}

function applyResult(runtime, walletRef, result) {
  const owner = walletRef.wallet.owner
  if (result.account === runtime.accounts[owner] && result.wallet === walletRef.wallet) return false
  // Both state and the actual existing wallet are installed in the same
  // synchronous turn. No callback, network send, or await between them.
  walletRef.entity[walletRef.key] = result.wallet.balance
  runtime.accounts[owner] = result.account
  return true
}

function submit(state, factories, owner, command) {
  const runtime = state?.[FIELD]
  const account = runtime?.accounts?.[owner]
  const walletRef = account && ownerWallet(state, factories, owner)
  if (!ordinaryOrbitalLaneSupported() || !hostRole(state) || runtime?.scope !== SCOPE || !account || !walletRef) return { code: 'unavailable', consumed: false }
  const result = applyOrbitalPurchaseCommand(account, walletRef.wallet, { matchId: runtime.matchId, partyId: owner }, command,
    context(state, runtime, factories, owner))
  const consumed = result.account.lastSequence !== account.lastSequence
  applyResult(runtime, walletRef, result)
  return { code: result.code, consumed }
}

/** Remote call site must pass the actual invited session party, not payload. */
export function acceptRemoteOrbitalOrder(state, factories, sessionParty, command) {
  const party = validOwner(sessionParty) && partyFor(state, sessionParty)
  if (state?.[FIELD]?.npcOnly) return { code: 'unavailable', consumed: false }
  if (!party || party.aiActive !== false || party.owner === 'AI' || party.localAutomationEnabled || party.llmControlled || sessionParty === state.humanPlayer || state.replayMode || !hostRole(state)) {
    return { code: 'unauthorized', consumed: false }
  }
  return submit(state, factories, sessionParty, command)
}

/** Host's own manual order uses the exact same state machine. */
export function acceptLocalOrbitalOrder(state, factories, command) {
  const owner = state?.humanPlayer
  const party = validOwner(owner) && partyFor(state, owner)
  if (state?.[FIELD]?.npcOnly) return { code: 'unavailable', consumed: false }
  if (!party || party.aiActive !== false || party.owner === 'AI' || party.localAutomationEnabled || party.llmControlled || state.replayMode || !hostRole(state)) {
    return { code: 'unauthorized', consumed: false }
  }
  return submit(state, factories, owner, command)
}

/** Only the real live host uses the shared research-ledger transaction. */
export function procureNominalNpcOrbitalResearch(state, factories) {
  const runtime = state?.[FIELD]
  if (state !== gameState || !ordinaryOrbitalLaneSupported() || !hostRole(state) || runtime?.scope !== SCOPE || state.replayMode || state.gamePaused || state.gameOver || (!runtime.npcOnly && !isMultiplayerActive(state))) return EMPTY_EVENTS
  const accepted = []
  for (const owner in runtime.accounts) {
    if (!Object.hasOwn(runtime.accounts, owner)) continue
    const party = partyFor(state, owner)
    if (owner === state.humanPlayer || party?.owner !== 'AI' || party.aiActive !== true || party.localAutomationEnabled || party.llmControlled) continue
    const walletRef = ownerWallet(state, factories, owner)
    if (!walletRef || walletRef.entity.currentlyBuilding) continue
    const choice = chooseNominalOrbitalResearch(runtime.accounts[owner], walletRef.wallet, context(state, runtime, factories, owner))
    if (choice && applyPerkPurchase(owner, choice.perkId, choice.expectedCost).ok) accepted.push(choice)
  }
  return accepted
}

/** Host-internal nominal economy orders only for existing unlocked classic NPCs. */
export function procureNominalNpcOrbitalOrders(state, factories) {
  const runtime = state?.[FIELD]
  if (!ordinaryOrbitalLaneSupported() || !hostRole(state) || runtime?.scope !== SCOPE || state.replayMode || state.gamePaused || state.gameOver || (!runtime.npcOnly && !isMultiplayerActive(state))) return EMPTY_EVENTS
  const accepted = []
  for (const owner of Object.keys(runtime.accounts)) {
    const party = partyFor(state, owner)
    if (owner === state.humanPlayer || party?.owner !== 'AI' || party.aiActive !== true || party.localAutomationEnabled || party.llmControlled) continue
    const account = runtime.accounts[owner]
    const walletRef = ownerWallet(state, factories, owner)
    // Do not interfere with an in-progress ordinary building; only use the
    // same existing economy budget, never a new wallet or world effect.
    if (!walletRef || walletRef.entity.currentlyBuilding) continue
    const command = chooseNominalOrbitalOrder(account, walletRef.wallet, context(state, runtime, factories, owner))
    if (!command) continue
    const result = submit(state, factories, owner, command)
    if (result.code === 'accepted' && result.consumed) accepted.push(command)
  }
  return accepted
}

/** Trusted replay adapter only; must not be used by a connection/message. */
export function applyRecordedOrbitalOrder(state, factories, command) {
  if (!state?.replayMode || !validOwner(command?.owner) || !hostRole(state) || (state[FIELD]?.npcOnly && command.owner === state.humanPlayer)) return { code: 'unauthorized', consumed: false }
  return submit(state, factories, command.owner, command)
}

/** Fixed host simulation step; event references are abstract purchase receipts. */
export function advanceOrbitalPurchaseRuntime(state, factories, simulationDeltaMs) {
  const runtime = state?.[FIELD]
  if (!ordinaryOrbitalLaneSupported() || !hostRole(state) || runtime?.scope !== SCOPE || state.gamePaused || state.gameOver ||
    !Number.isFinite(simulationDeltaMs) || simulationDeltaMs <= 0 || !validTick(runtime.tick) || runtime.tick >= Number.MAX_SAFE_INTEGER) return EMPTY_EVENTS
  // The idle fixed-step path neither constructs an owners array nor a
  // receipt array. Advance the shared tick once, at the first pending seat.
  let advancedTick = false
  let events = EMPTY_EVENTS
  for (const owner in runtime.accounts) {
    if (!Object.hasOwn(runtime.accounts, owner) || (runtime.npcOnly && owner === state.humanPlayer)) continue
    const account = runtime.accounts[owner]
    if (!account.active && account.queue.length === 0 && !account.pendingCargo?.length) continue
    if (!advancedTick) { runtime.tick += 1; advancedTick = true }
    const walletRef = ownerWallet(state, factories, owner)
    if (!walletRef) continue
    const result = advanceOrbitalPurchases(account, walletRef.wallet,
      context(state, runtime, factories, owner, !account.active), simulationDeltaMs)
    applyResult(runtime, walletRef, result)
    if (result.event) {
      if (events === EMPTY_EVENTS) events = []
      events.push(result.event)
    }
  }
  return events
}

/** Only pass verified recipient identity from the chosen session. */
export function makeOwnerOrbitalSnapshot(state, recipient, authenticatedParty) {
  const runtime = state?.[FIELD]
  if (!ordinaryOrbitalLaneSupported() || !hostRole(state) || runtime?.scope !== SCOPE || runtime.npcOnly || recipient !== authenticatedParty || !partyFor(state, recipient)) return null
  return projectOrbitalPurchaseAccount(runtime.accounts[recipient], { matchId: runtime.matchId, partyId: authenticatedParty }, state.simulationTime)
}

/**
 * Guest-side projection installation. Only the authoritative host snapshot
 * adapter may pass authenticatedHost=true. Never install a foreign account,
 * grant money, or modify the host-transaction runtime from this view.
 */
export function applyOwnerOrbitalSnapshot(state, projection, authenticatedHost) {
  if (!ordinaryOrbitalLaneSupported() || !state || authenticatedHost !== true || state.multiplayerSession?.localRole !== 'client' ||
    state.multiplayerSession.isRemote !== true || !validOwner(state.humanPlayer) || !validMatch(state.gameInstanceId)) return false
  if (projection == null) {
    state.remoteOrbitalPurchaseView = null
    resetGuestOrbitalLaunchObservation(state)
    return true
  }
  if (projection.owner !== state.humanPlayer || !validMatch(projection.matchId)) return false
  // Validate exactly the same saved-account fields, excluding host-only tick.
  const restored = restoreOrbitalPurchaseAccount({ ...projection, scope: 'orbitalPurchaseAuthorityV1', lastTick: -1 }, projection.matchId, state.humanPlayer)
  if (!restored || (projection.returnBlocked !== undefined && typeof projection.returnBlocked !== 'boolean') ||
      (projection.returnRemainingMs !== undefined && (!Number.isFinite(projection.returnRemainingMs) || projection.returnRemainingMs < 0 || projection.returnRemainingMs > ORBITAL_RETURN_SEQUENCE_MS))) return false
  const restoredView = { ...restored, returnBlocked: projection.returnBlocked === true }
  const previous = state.remoteOrbitalPurchaseView
  if (previous?.instance === state.gameInstanceId && previous.view.owner === state.humanPlayer &&
    (previous.view.matchId !== restored.matchId || previous.view.lastSequence > restored.lastSequence ||
      (previous.view.returnReadyAt ?? 0) > restored.returnReadyAt ||
      ((previous.view.returnReadyAt ?? 0) === restored.returnReadyAt && previous.view.returnBlocked === false && restoredView.returnBlocked))) return false
  if (!(previous?.instance === state.gameInstanceId && sameOrbitalOrderDisplay(previous.view, restoredView))) {
    state.remoteOrbitalPurchaseView = { instance: state.gameInstanceId,
      view: { ...projectOrbitalPurchaseAccount(restored, { matchId: restored.matchId, partyId: state.humanPlayer }), returnBlocked: restoredView.returnBlocked, returnRemainingMs: projection.returnRemainingMs ?? 0 } }
  }
  // Observe even an unchanged accepted projection: a rejoin of the same
  // account must first establish its new connection's baseline.
  observeOwnGuestOrbitalCompletion(state, restored, projection.returnRemainingMs)
  return true
}

/** Own view for either role; never falls back to another party's account. */
export function readOwnOrbitalOrderView(state) {
  if (!state || !validOwner(state.humanPlayer)) return null
  if (hostRole(state)) return makeOwnerOrbitalSnapshot(state, state.humanPlayer, state.humanPlayer)
  const stored = state.remoteOrbitalPurchaseView
  return stored?.instance === state.gameInstanceId && stored.view.owner === state.humanPlayer ? stored.view : null
}
