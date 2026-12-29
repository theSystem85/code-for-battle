// FEAT-36d89a5c21d244fe85edf2ac2c19b292 (#1405, civilian solar) and
// FEAT-c95624c1df0b4e4191cb9a3ac31edec0 (#1406, civilian compute).
//
// Purely abstract civilian orbital payloads: ordinary fictional purchases that
// complete through the normal Buildings production queue and are displayed as
// owned counts. Deliberately standalone and fictional:
// - A payload NEVER becomes a map building. There is no placement mode, no
//   ground structure, no map sprite and no sell/refund path for it.
// - Only the completed solar ledger feeds ordinary civilian grid generation via a receiver (see civilianReceiver.js). No combat, reconnaissance, surveillance,
//   attack-drone control, targeting, guidance, weapon, radio/beam, propulsion,
//   flight-engineering, AI, physics or network integration. The capacity
//   numbers are fictional game values, not physical engineering specifications.
// - Owned counts persist only on the ordinary local game path, following the
//   scopedProductionLedger owner-storage contract; multiplayer, replay and
//   editor sessions are explicitly gated instead of diverging.
import { CIVILIAN_VOLUME_PRICING, createCivilianVolumeCounts, quoteCivilianVolumePrice } from './civilianVolumePricing.js'
import { isOrdinaryLocalGameScope } from './scopedProductionLedger.js'
import { isMultiplayerActive } from '../pwa/liveUpdate.js'
import { readDedicatedOrbitalView } from './orbitalOrderView.js'
import { isOrbitalReturnPending, orbitalReturnDeadline, validOrbitalReturnDeadline, ORBITAL_RETURN_REQUIREMENT } from './orbitalReturnTiming.js'

const HOLDINGS_SCOPE = 'civilianOrbitalHoldingsV1'

// Each payload type maps to one independent civilian purchase category. The
// research perks unlock all four Buildings-menu entries individually.
export const CIVILIAN_ORBITAL_PAYLOADS = Object.freeze({
  civilianSolarArray: Object.freeze({
    category: 'solar',
    researchPerk: 'tc.orbit.solar',
    abstractCapacityPerPurchase: 100,
    capacityUnit: 'MW'
  }),
  civilianComputeStation: Object.freeze({
    category: 'compute',
    researchPerk: 'tc.orbit.compute',
    abstractCapacityPerPurchase: 25,
    capacityUnit: 'abstract compute units'
  }),
  civilianEarthObservation: Object.freeze({
    category: 'observation',
    researchPerk: 'tc.orbit.observation',
    fixedPrice: 10000,
    abstractCapacityPerPurchase: 1,
    capacityUnit: 'abstract observation units'
  }),
  civilianBroadbandRelay: Object.freeze({
    category: 'broadband',
    researchPerk: 'tc.orbit.broadband',
    abstractCapacityPerPurchase: 1,
    capacityUnit: 'abstract bandwidth units'
  })
})

export const ORBITAL_CARGO_LIMIT = 10

export const CIVILIAN_ORBITAL_PAYLOAD_TYPES = Object.freeze(Object.keys(CIVILIAN_ORBITAL_PAYLOADS))

export function isCivilianOrbitalPayloadType(type) {
  return Object.hasOwn(CIVILIAN_ORBITAL_PAYLOADS, type)
}

export function getCivilianOrbitalPayloadInfo(type) {
  return Object.hasOwn(CIVILIAN_ORBITAL_PAYLOADS, type) ? CIVILIAN_ORBITAL_PAYLOADS[type] : null
}

// ---------------------------------------------------------------------------
// Owned-counts ledger (safe owner storage, mirroring scopedProductionLedger)
// ---------------------------------------------------------------------------

const normalizeOwner = owner => owner === 'player' ? 'player1' : owner
const safeCount = n => Number.isSafeInteger(n) && n >= 0

export function isCivilianOrbitalLocalScope(state) {
  if (isOrdinaryLocalGameScope(state)) return true
  // Ordinary save loading regenerates dormant invite metadata on AI seats.
  // Those seats are still AI, not connected peers. Do not mutate invitation
  // state or loosen the shared statistics ledger; classify only this fictional
  // local purchase and reject any actual peer, replay, editor or automation.
  if (!state || isMultiplayerActive(state) || state.replayMode || state.replay?.recordingActive ||
      state.mapEditMode || state.isSpectator || !Array.isArray(state.partyStates)) return false
  const session = state.multiplayerSession
  if (session && (session.localRole !== 'host' || session.isRemote === true || session.status !== 'idle')) return false
  const own = state.partyStates.find(p => p.partyId === state.humanPlayer)
  if (own?.aiActive !== false || own.localAutomationEnabled === true || own.llmControlled === true ||
      typeof own.owner !== 'string' || !own.owner || own.owner === 'AI') return false
  return state.partyStates.every(p => p.partyId === state.humanPlayer ||
    (p.owner === 'AI' && p.aiActive === true && p.lastConnectedAt == null &&
      p.localAutomationEnabled !== true && p.llmControlled !== true))
}


export function createCivilianOrbitalHoldings(owner) {
  const normalized = normalizeOwner(owner)
  // Mutable on purpose: recordCivilianOrbitalPayloadCompletion increments the
  // counts in place, exactly like scopedProductionLedger. Only the display
  // snapshot returned by getCivilianOrbitalOwnedCounts is frozen.
  return ['player1', 'player2', 'player3', 'player4'].includes(normalized)
    ? { scope: HOLDINGS_SCOPE, owner: normalized, solar: 0, compute: 0, observation: 0, broadband: 0, purchaseSequence: 0, returnReadyAt: 0, pendingCargo: [] }
    : null
}

export function restoreCivilianOrbitalHoldings(value) {
  if (value?.scope !== HOLDINGS_SCOPE || !['player1', 'player2', 'player3', 'player4'].includes(normalizeOwner(value.owner)) ||
      !safeCount(value.solar) || !safeCount(value.compute) ||
      (value.observation !== undefined && !safeCount(value.observation)) ||
      (value.broadband !== undefined && !safeCount(value.broadband)) ||
      (value.returnReadyAt !== undefined && !validOrbitalReturnDeadline(value.returnReadyAt)) || !validOrbitalCargo(value.pendingCargo)) return null
  return { scope: HOLDINGS_SCOPE, owner: normalizeOwner(value.owner), solar: value.solar, compute: value.compute,
    observation: value.observation ?? 0, broadband: value.broadband ?? 0,
    purchaseSequence: safeCount(value.purchaseSequence) ? value.purchaseSequence : 0, returnReadyAt: value.returnReadyAt ?? 0, pendingCargo: [...(value.pendingCargo ?? [])] }
}

/** Serialize only for the owning local human on the ordinary local game path. */
export function serializeCivilianOrbitalHoldings(state) {
  const ledger = state?.civilianOrbitalHoldings
  if (state?.orbitalPurchaseRuntime?.scope === 'orbitalPurchaseRuntimeV1' && !state.orbitalPurchaseRuntime.npcOnly) return null
  // A connected host can still have a deferred promotion because a human
  // legacy order is pending. Preserve its already-completed local holdings
  // in the save, without authorizing any new legacy purchases in multiplayer.
  const deferredHost = state?.orbitalPurchaseRuntime?.npcOnly === true && state.multiplayerSession?.localRole === 'host' &&
    isMultiplayerActive(state) && !state.replayMode && !state.mapEditMode && !state.isSpectator
  return (isCivilianOrbitalLocalScope(state) || deferredHost) && ledger?.owner === normalizeOwner(state?.humanPlayer)
    ? restoreCivilianOrbitalHoldings(ledger)
    : null
}

/**
 * Own ordinary civilian state that may record payload completions. Mirrors the
 * scopedProductionLedger guards: started, not over, ordinary local scope and
 * the ledger belongs to the local human player. Ordinary local games that
 * predate the ledger (old saves, built-in missions) lazily start an empty
 * ledger for the local human so every ordinary local path can own purchases
 * without silent divergence; foreign or corrupt ledgers are never overwritten.
 */
function recordableHoldings(state) {
  if (state?.orbitalPurchaseRuntime?.scope === 'orbitalPurchaseRuntimeV1' && !state.orbitalPurchaseRuntime.npcOnly) return null
  const ledger = state?.civilianOrbitalHoldings
  if (state?.gameStarted !== true || state.gameOver || state.localPlayerDefeated || !isCivilianOrbitalLocalScope(state)) return null
  if (ledger?.scope === HOLDINGS_SCOPE && ledger.owner === normalizeOwner(state?.humanPlayer)) return ledger
  if (!ledger) {
    const created = createCivilianOrbitalHoldings(state?.humanPlayer)
    if (created) {
      state.civilianOrbitalHoldings = created
      return created
    }
  }
  return null
}

export function validOrbitalCargo(cargo) {
  return cargo === undefined || (Array.isArray(cargo) && cargo.length <= ORBITAL_CARGO_LIMIT && cargo.every(isCivilianOrbitalPayloadType))
}

export function countsWithOrbitalCargo(counts, cargo = []) {
  const result = { ...counts }
  for (const type of cargo) {
    const category = getCivilianOrbitalPayloadInfo(type)?.category
    if (category && result[category] < Number.MAX_SAFE_INTEGER) result[category]++
  }
  return result
}

export function dispatchLocalOrbitalCargo(state, hasQueuedPayload) {
  const ledger = recordableHoldings(state)
  const cargo = ledger?.pendingCargo


  if (!cargo?.length || isOrbitalReturnPending(ledger, state.simulationTime) ||
      (hasQueuedPayload && cargo.length < ORBITAL_CARGO_LIMIT)) return []
  Object.assign(ledger, countsWithOrbitalCargo(ledger, cargo))
  ledger.pendingCargo = []
  ledger.returnReadyAt = orbitalReturnDeadline(state.simulationTime)
  return cargo
}

const seenPurchases = new WeakMap()

/**
 * Record exactly one completed abstract civilian payload purchase. `purchaseKey`
 * identifies the queue item; repeating the same key (or a missing/invalid one)
 * never double-counts. Returns true only when the count actually increased.
 */
export function recordCivilianOrbitalPayloadCompletion(state, type, purchaseKey, deferDispatch = false) {
  const info = getCivilianOrbitalPayloadInfo(type)
  const ledger = recordableHoldings(state)
  if (!info || !ledger || !safeCount(ledger[info.category])) return false
  if (countsWithOrbitalCargo(ledger, ledger.pendingCargo)[info.category] === Number.MAX_SAFE_INTEGER || (ledger.pendingCargo?.length ?? 0) >= ORBITAL_CARGO_LIMIT) return false
  if (typeof purchaseKey !== 'string' || purchaseKey.length === 0 || purchaseKey.length > 256) return false
  let seen = seenPurchases.get(ledger)
  if (!seen) { seen = new Set(); seenPurchases.set(ledger, seen) }
  if (seen.has(purchaseKey)) return false
  seen.add(purchaseKey)
  if (deferDispatch) {
    ledger.pendingCargo ??= []
    ledger.pendingCargo.push(type)
  } else {
    ledger[info.category]++
    ledger.returnReadyAt = orbitalReturnDeadline(state.simulationTime)
  }
  return true
}

/** Display-only owned counts per category; never gameplay state. */
export function getCivilianOrbitalOwnedCounts(state) {
  const dedicated = readDedicatedOrbitalView(state)
  if (dedicated && ['solar', 'compute', 'observation', 'broadband'].every(category => safeCount(dedicated.counts?.[category]))) return Object.freeze({ ...dedicated.counts })
  const ledger = state?.civilianOrbitalHoldings
  if (ledger?.scope !== HOLDINGS_SCOPE || (state?.humanPlayer && ledger.owner !== normalizeOwner(state.humanPlayer)) || !safeCount(ledger.solar) || !safeCount(ledger.compute) ||
      (ledger.observation !== undefined && !safeCount(ledger.observation)) ||
      (ledger.broadband !== undefined && !safeCount(ledger.broadband))) {
    return Object.freeze({ solar: 0, compute: 0, observation: 0, broadband: 0 })
  }
  return Object.freeze({ solar: ledger.solar, compute: ledger.compute, observation: ledger.observation ?? 0, broadband: ledger.broadband ?? 0 })
}

/**
 * Committed purchases per category: owned counts plus queue entries that are
 * already committed but not completed yet. `buildingItems` is the live queue
 * array; `currentBuilding` (if provided) is excluded because the caller quotes
 * the price for that very item. Returns a fresh frozen snapshot.
 */
export function getCivilianOrbitalCommittedCounts(state, buildingItems, currentBuilding = null) {
  const dedicated = readDedicatedOrbitalView(state)
  const ownLedger = state?.civilianOrbitalHoldings?.owner === normalizeOwner(state?.humanPlayer) ? state.civilianOrbitalHoldings : null
  const counts = countsWithOrbitalCargo(getCivilianOrbitalOwnedCounts(state), dedicated?.pendingCargo ?? ownLedger?.pendingCargo ?? [])
  const currentKey = dedicated ? null : currentBuilding?.civilianPurchaseKey || null
  const items = dedicated ? (dedicated.active ? [dedicated.active, ...dedicated.queue] : dedicated.queue) : buildingItems || []
  for (const item of items) {
    const info = getCivilianOrbitalPayloadInfo(item?.type)
    if (!info) continue
    if (currentKey && item.civilianPurchaseKey && item.civilianPurchaseKey === currentKey) continue
    if (counts[info.category] < Number.MAX_SAFE_INTEGER) counts[info.category] += 1
  }
  return Object.freeze(counts)
}

/**
 * Whole-currency quote for the next purchase of `type` using the generic
 * civilian volume policy (2000 initial, x0.8 per prior committed purchase of
 * the same category, rounded, floor 500). Null for other types.
 */
export function quoteNextCivilianOrbitalPrice(state, type, buildingItems, currentBuilding = null) {
  const info = getCivilianOrbitalPayloadInfo(type)
  if (!info) return null
  if (info.fixedPrice !== undefined) return info.fixedPrice
  return quoteCivilianVolumePrice(info.category, getCivilianOrbitalCommittedCounts(state, buildingItems, currentBuilding))
}

/** Total invested currency for `count` completed purchases of `type`, in quote order. */
export function getCivilianOrbitalInvestedTotal(type, count) {
  const info = getCivilianOrbitalPayloadInfo(type)
  if (!info || !safeCount(count)) return 0
  if (info.fixedPrice !== undefined) return Math.min(Number.MAX_SAFE_INTEGER, info.fixedPrice * count)
  let total = 0
  for (let index = 0; index < count; index++) {
    const price = quoteCivilianVolumePrice(info.category, { ...createCivilianVolumeCounts(), [info.category]: index })
    if (price === CIVILIAN_VOLUME_PRICING.minimum) {
      // The floor makes all remaining prices equal; never loop over an
      // enormous count loaded from a malformed or very old local save.
      return Math.min(Number.MAX_SAFE_INTEGER, total + (count - index) * price)
    }
    total += price
  }
  return total
}

/** Display-only owned/capacity line for one payload type, or null for others. */
export function describeCivilianOrbitalHoldings(type, state) {
  const info = getCivilianOrbitalPayloadInfo(type)
  if (!info) return null
  const count = getCivilianOrbitalOwnedCounts(state)[info.category]
  return `${count} owned · ${count * info.abstractCapacityPerPurchase} ${info.capacityUnit}`
}

/**
 * Explicit gate for sessions that cannot safely own civilian payload counts
 * (another human connected). Returns the notification reason or null. Replay
 * and editor sessions are gated by their own ordinary production rules.
 */
export function getCivilianOrbitalBuildBlock(state) {
  if ((state?.orbitalPurchaseRuntime?.scope === 'orbitalPurchaseRuntimeV1' && !state.orbitalPurchaseRuntime.npcOnly) || state?.remoteOrbitalPurchaseView) return 'Use the separate orbital order lane.'
  if (isMultiplayerActive(state)) {
    return 'Orbital payloads are available in single-player games only.'
  }
  if (!isCivilianOrbitalLocalScope(state)) {
    return 'Orbital payloads require an ordinary local game without replay, editor or automated control.'
  }
  if (state.civilianOrbitalHoldings?.owner === normalizeOwner(state.humanPlayer) && isOrbitalReturnPending(state.civilianOrbitalHoldings, state.simulationTime)) return ORBITAL_RETURN_REQUIREMENT
  return null
}

let purchaseSequence = 0

/** Unique per-item key so one completion can never be recorded twice. */
export function createCivilianPurchaseKey(state) {
  const ledger = recordableHoldings(state)
  // Persist the sequence with the ordinary owned-count ledger. In-flight keys
  // restored from a save cannot collide with newly queued purchases after a
  // browser reload, even when the session identifier stays the same.
  if (ledger) {
    const prior = safeCount(ledger.purchaseSequence) ? ledger.purchaseSequence : 0
    if (prior === Number.MAX_SAFE_INTEGER) throw new RangeError('Civilian purchase sequence exhausted')
    ledger.purchaseSequence = prior + 1
    return `civilian-orbital:${state?.currentSessionId || 'match'}:${ledger.purchaseSequence}`
  }
  purchaseSequence += 1
  return `civilian-orbital:transient:${purchaseSequence}`
}
