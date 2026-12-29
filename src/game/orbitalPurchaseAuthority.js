// Standalone candidate for authoritative, abstract in-game orbital purchases.
// This reducer is deliberately not connected to production, network, or save
// entry points yet. The host adapter must atomically install BOTH returned
// account and wallet, bind commands to the authenticated session party, and
// share the recipient-only projection. No map objects or operational effects.
import { isOrbitalReturnPending, orbitalReturnDeadline, orbitalReturnClock, validOrbitalReturnDeadline } from './orbitalReturnTiming.js'
import { CIVILIAN_ORBITAL_PAYLOAD_TYPES, getCivilianOrbitalPayloadInfo, restoreCivilianOrbitalHoldings, countsWithOrbitalCargo, ORBITAL_CARGO_LIMIT, validOrbitalCargo } from './civilianOrbitalPayloads.js'
import { quoteCivilianVolumePrice } from './civilianVolumePricing.js'
import { buildingPrerequisites } from '../production/buildingPrerequisites.js'
import { hasOperationalBuilding } from '../production/researchCenterRequirements.js'
import { getMissingBuildingRequirements } from '../production/buildingRequirements.js'
import { getConstructionAssemblySpeedMultiplier } from '../production/assemblyBonuses.js'
import { getPerk } from '../perks/perkCatalog.js'
import { getProductionDuration } from '../production/timing.js'

const SCOPE = 'orbitalPurchaseAuthorityV1'
const CATEGORIES = ['solar', 'compute', 'observation', 'broadband']
const MAX_QUEUE = 20
const MAX_SEQUENCE = Number.MAX_SAFE_INTEGER - 1
const validOwner = owner => typeof owner === 'string' && /^player[1-4]$/.test(owner)
const validMatch = match => typeof match === 'string' && match.length > 0 && match.length <= 160
const safeCount = count => Number.isSafeInteger(count) && count >= 0
const safeCurrency = balance => Number.isFinite(balance) && balance >= 0 && balance <= Number.MAX_SAFE_INTEGER
const validSequence = sequence => Number.isSafeInteger(sequence) && sequence > 0 && sequence <= MAX_SEQUENCE
const validTime = time => Number.isFinite(time) && time >= 0 && time <= Number.MAX_SAFE_INTEGER
const copyCounts = counts => Object.fromEntries(CATEGORIES.map(category => [category, counts[category]]))
const validCounts = counts => counts && CATEGORIES.every(category => safeCount(counts[category]))
const sameBinding = (account, binding) => binding?.partyId === account?.owner && binding?.matchId === account?.matchId
const quote = (type, counts) => {
  const info = getCivilianOrbitalPayloadInfo(type)
  return info ? info.fixedPrice ?? quoteCivilianVolumePrice(info.category, counts) : null
}

/** Initialize from completed counts in the former single-owner save, if any. */
export function createOrbitalPurchaseAccount(matchId, owner, legacyHoldings = null) {
  if (!validMatch(matchId) || !validOwner(owner)) return null
  const old = legacyHoldings == null ? null : restoreCivilianOrbitalHoldings(legacyHoldings)
  if (legacyHoldings != null && (!old || old.owner !== owner)) return null
  return {
    scope: SCOPE, matchId, owner,
    counts: old ? copyCounts(old) : { solar: 0, compute: 0, observation: 0, broadband: 0 },
    returnReadyAt: old?.returnReadyAt ?? 0, pendingCargo: old?.pendingCargo ?? [],
    lastSequence: 0, lastOutcome: null, lastTick: -1, queue: [], active: null, paused: false
  }
}

const OUTCOMES = new Set(['accepted', 'requirements', 'queue-full', 'invalid-item', 'paused', 'count-limit', 'refund-overflow', 'return-pending'])
function restoreItem(item, lastSequence) {
  if (!getCivilianOrbitalPayloadInfo(item?.type) || !validSequence(item.sequence) || item.sequence > lastSequence) return null
  return { type: item.type, sequence: item.sequence }
}

/** Fail closed on malformed or foreign saved state; no repair by fabrication. */
export function restoreOrbitalPurchaseAccount(value, matchId, owner) {
  if (!validMatch(matchId) || !validOwner(owner) || value?.scope !== SCOPE || value.matchId !== matchId || value.owner !== owner ||
    !validCounts(value.counts) || !validOrbitalCargo(value.pendingCargo) || (value.returnReadyAt !== undefined && !validOrbitalReturnDeadline(value.returnReadyAt)) || !safeCount(value.lastSequence) || value.lastSequence > MAX_SEQUENCE ||
    !Number.isSafeInteger(value.lastTick) || value.lastTick < -1 ||
    typeof value.paused !== 'boolean' || !Array.isArray(value.queue) || value.queue.length > MAX_QUEUE ||
    (value.lastSequence === 0 ? value.lastOutcome !== null : !OUTCOMES.has(value.lastOutcome))) return null
  const queue = value.queue.map(item => restoreItem(item, value.lastSequence))
  if (queue.some(item => !item) || queue.some((item, index) => index > 0 && item.sequence <= queue[index - 1].sequence)) return null
  let active = null
  if (value.active !== null) {
    const item = restoreItem(value.active, value.lastSequence)
    const { price, paid, durationMs, elapsedMs } = value.active || {}
    if (!item || queue.length >= MAX_QUEUE || queue.some(queued => queued.sequence <= item.sequence) ||
      value.counts[getCivilianOrbitalPayloadInfo(item.type).category] >= Number.MAX_SAFE_INTEGER || price !== quote(item.type, countsWithOrbitalCargo(value.counts, value.pendingCargo)) || !safeCount(paid) || !validTime(durationMs) || durationMs <= 0 ||
      !validTime(elapsedMs) || elapsedMs >= durationMs || paid !== Math.floor(price * elapsedMs / durationMs)) return null
    active = { ...item, price, paid, durationMs, elapsedMs }
  }
  return { scope: SCOPE, matchId, owner, counts: copyCounts(value.counts), returnReadyAt: value.returnReadyAt ?? 0, pendingCargo: [...(value.pendingCargo ?? [])], lastSequence: value.lastSequence,
    lastOutcome: value.lastOutcome, lastTick: value.lastTick, queue, active, paused: value.paused }
}

function isAuthorityContext(account, wallet, world) {
  return validOwner(account?.owner) && account.scope === SCOPE && validMatch(account.matchId) &&
    wallet?.owner === account.owner && safeCurrency(wallet.balance) && world?.authoritative === true &&
    world.matchId === account.matchId && world.gameStarted === true && !world.gameOver && !world.mapEditMode && !world.isSpectator &&
    Array.isArray(world.partyStates) && world.partyStates.some(party => party.partyId === account.owner) &&
    !world.defeatedPlayers?.has?.(account.owner) && !world.defeatedPlayers?.includes?.(account.owner)
}

// Existing sidebar and research prerequisites, evaluated from authoritative
// faction-owned facilities and purchased perk state; no guest-supplied flags.
function hasOrbitalFacilities(world, owner, type) {
  const info = getCivilianOrbitalPayloadInfo(type)
  const metadata = buildingPrerequisites[type]
  if (!info || !metadata || !Array.isArray(world.buildings) || metadata.researchPerk !== info.researchPerk) return false
  const owned = world.buildings.filter(building => building?.owner === owner && building.health > 0 &&
    !building.isBeingSold && building.constructionFinished !== false)
  const types = new Set(owned.map(building => building.type))
  return !getMissingBuildingRequirements(type, types).length && hasOperationalBuilding(owned, 'technologyResearchCenter', owner) &&
    Array.isArray(metadata.operationalPrerequisiteAll) && metadata.operationalPrerequisiteAll.every(required => hasOperationalBuilding(owned, required, owner)) &&
    hasOperationalBuilding(owned, 'constructionYard', owner)
}

function hasRequirements(world, owner, type) {
  const info = getCivilianOrbitalPayloadInfo(type)
  const owned = world.perks?.owners?.[owner]?.owned
  return Boolean(info && Array.isArray(owned) && owned.includes(info.researchPerk) && hasOrbitalFacilities(world, owner, type))
}

/** An individual research choice only when the corresponding nominal first
 * purchase is actually affordable and all ordinary facilities are operational.
 * Existing parent research and facility construction remain independent.
 */
export function chooseNominalOrbitalResearch(account, wallet, world) {
  if (!isAuthorityContext(account, wallet, world) || world.gamePaused || account.paused || account.active || account.queue.length || chooseNominalOrbitalOrder(account, wallet, world)) return null
  const ledger = world.perks?.owners?.[account.owner]
  if (!Array.isArray(ledger?.owned) || !safeCount(ledger.earned) || !safeCount(ledger.spent) || ledger.spent > ledger.earned) return null
  for (const type of CIVILIAN_ORBITAL_PAYLOAD_TYPES) {
    const info = getCivilianOrbitalPayloadInfo(type), perk = getPerk(info.researchPerk)
    if (!perk || account.counts[info.category] !== 0 || ledger.owned.includes(perk.id) ||
      ledger.earned - ledger.spent < perk.cost || wallet.balance < quote(type, account.counts) || !hasOrbitalFacilities(world, account.owner, type)) continue
    if (perk.requires.all ? perk.requires.all.every(id => ledger.owned.includes(id)) : perk.requires.any.some(id => ledger.owned.includes(id))) {
      return { owner: account.owner, perkId: perk.id, expectedCost: perk.cost }
    }
  }
  return null
}

/** A nominal first purchase, from the exact same economy and perk gates.
 * No autonomous research, construction, target selection or operational effects.
 */
export function chooseNominalOrbitalOrder(account, wallet, world) {
  if (!isAuthorityContext(account, wallet, world) || world.gamePaused || account.paused || account.active || account.queue.length || isOrbitalReturnPending(account, world.simulationTime) || account.lastSequence >= MAX_SEQUENCE) return null
  for (const type of CIVILIAN_ORBITAL_PAYLOAD_TYPES) {
    const category = getCivilianOrbitalPayloadInfo(type).category
    if (account.counts[category] !== 0 || !hasRequirements(world, account.owner, type) || wallet.balance < quote(type, account.counts)) continue
    return { action: 'enqueue', type, owner: account.owner, matchId: account.matchId, sequence: account.lastSequence + 1 }
  }
  return null
}

function durationFor(world, owner, price) {
  const yards = world.buildings.filter(building => building?.owner === owner && building.type === 'constructionYard' &&
    building.health > 0 && !building.isBeingSold && !building.powerDisconnected && building.constructionFinished !== false).length
  if (yards === 0) return null
  // Power modifier must come from the authoritative owner's ordinary game
  // economy. It is not accepted from the purchase command.
  const powerModifier = world.powerModifierByOwner?.[owner]
  if (!Number.isFinite(powerModifier) || powerModifier <= 0 || powerModifier > 1) return null
  const durationMs = getProductionDuration(price, true, (yards + 1) * getConstructionAssemblySpeedMultiplier(world.buildings, owner), powerModifier)
  return validTime(durationMs) && durationMs > 0 ? durationMs : null
}

function outcome(account, wallet, code, event = null) {
  return { account, wallet, code, event }
}

const COMMAND_KEYS = {
  enqueue: ['action', 'matchId', 'owner', 'sequence', 'type'],
  cancel: ['action', 'itemSequence', 'matchId', 'owner', 'sequence'],
  pause: ['action', 'matchId', 'owner', 'sequence'],
  resume: ['action', 'matchId', 'owner', 'sequence']
}
function validCommand(command) {
  if (!command || !Object.hasOwn(COMMAND_KEYS, command.action)) return false
  const keys = COMMAND_KEYS[command.action]
  return Object.keys(command).sort().join(',') === keys.join(',') && validSequence(command.sequence) &&
    (command.action !== 'enqueue' || Boolean(getCivilianOrbitalPayloadInfo(command.type))) &&
    (command.action !== 'cancel' || validSequence(command.itemSequence))
}

/**
 * Pure host transaction. `binding` must be derived from the authenticated
 * connection (or a trusted local/replay caller), never from `command`.
 * Authenticated, correctly sequenced requests consume a sequence even on a
 * business-rule rejection. Replays, gaps, and spoofed commands mutate nothing.
 */
export function applyOrbitalPurchaseCommand(account, wallet, binding, command, world) {
  if (!isAuthorityContext(account, wallet, world) || !sameBinding(account, binding) ||
    !validCommand(command) || command.owner !== account.owner || command.matchId !== account.matchId) {
    return outcome(account, wallet, 'unauthorized')
  }
  if (command.sequence <= account.lastSequence) return outcome(account, wallet, 'duplicate')
  if (command.sequence !== account.lastSequence + 1) return outcome(account, wallet, 'sequence-gap')
  const finish = (code, changes = {}, nextWallet = wallet) => outcome({ ...account, ...changes,
    lastSequence: command.sequence, lastOutcome: code }, nextWallet, code)
  if (command.action === 'enqueue') {
    if (world.gamePaused) return finish('paused')
    if (isOrbitalReturnPending(account, world.simulationTime)) return finish('return-pending')
    if (!hasRequirements(world, account.owner, command.type)) return finish('requirements')
    if (account.queue.length + (account.active ? 1 : 0) >= MAX_QUEUE) return finish('queue-full')
    const info = getCivilianOrbitalPayloadInfo(command.type)
    if (account.counts[info.category] >= Number.MAX_SAFE_INTEGER) return finish('count-limit')
    return finish('accepted', { queue: [...account.queue, { type: command.type, sequence: command.sequence }] })
  }
  if (command.action === 'pause' || command.action === 'resume') return finish('accepted', { paused: command.action === 'pause' })
  if (account.active?.sequence === command.itemSequence) {
    const balance = wallet.balance + account.active.paid
    if (!safeCurrency(balance)) return finish('refund-overflow')
    return finish('accepted', { active: null, paused: false }, { ...wallet, balance })
  }
  const index = account.queue.findIndex(item => item.sequence === command.itemSequence)
  if (index < 0) return finish('invalid-item')
  return finish('accepted', { queue: account.queue.filter((_, n) => n !== index) })
}

/**
 * Pure host simulation step. Progress and debit agree in one returned object;
 * no state advances while the game, lane, prerequisites, or funds are blocked.
 * Caller supplies already slider-scaled simulation time and lane availability.
 * At most one completion per tick, like ordinary production. No client time.
 */
export function advanceOrbitalPurchases(account, wallet, world, simulationDeltaMs) {
  if (!isAuthorityContext(account, wallet, world) || !validTime(simulationDeltaMs) || !safeCount(world.tick)) return outcome(account, wallet, 'unauthorized')
  if (world.tick <= account.lastTick) return outcome(account, wallet, 'duplicate-tick')
  if (!account.active && account.queue.length === 0 && !account.pendingCargo?.length) return outcome(account, wallet, 'idle')
  // Persist the tick for a real pending purchase, even when blocked; duplicate
  // invocations of the same host tick cannot later charge or advance it. Idle
  // accounts preserve identity without allocation.
  const ticked = { ...account, lastTick: world.tick }
  if (world.gamePaused || account.paused || world.buildingLaneAvailableByOwner?.[account.owner] !== true || simulationDeltaMs === 0) {
    return outcome(ticked, wallet, 'paused')
  }
  // Cancellation of the last queued item releases the already completed cargo.
  if (!account.active && !account.queue.length && account.pendingCargo?.length && !isOrbitalReturnPending(account, world.simulationTime)) {
    const cargo = account.pendingCargo
    return outcome({ ...ticked, counts: countsWithOrbitalCargo(account.counts, cargo), pendingCargo: [], returnReadyAt: orbitalReturnDeadline(world.simulationTime) }, wallet, 'completed', { owner: account.owner, matchId: account.matchId, type: cargo[0], cargo })
  }
  let next = ticked
  let active = account.active
  if (!active) {
    if (isOrbitalReturnPending(account, world.simulationTime)) return outcome(ticked, wallet, 'return-pending')
    const item = account.queue[0]
    if (!item) return outcome(ticked, wallet, 'idle')
    if (!hasRequirements(world, account.owner, item.type)) return outcome(ticked, wallet, 'requirements')
    const info = getCivilianOrbitalPayloadInfo(item.type)
    if (account.counts[info.category] >= Number.MAX_SAFE_INTEGER) return outcome(ticked, wallet, 'count-limit')
    const price = quote(item.type, countsWithOrbitalCargo(account.counts, account.pendingCargo))
    const durationMs = durationFor(world, account.owner, price)
    if (!durationMs) return outcome(ticked, wallet, 'requirements')
    active = { ...item, price, paid: 0, durationMs, elapsedMs: 0 }
    next = { ...ticked, queue: account.queue.slice(1), active }
  }
  if (!hasRequirements(world, account.owner, active.type)) return outcome(next, wallet, 'requirements')
  const elapsedMs = Math.min(active.durationMs, active.elapsedMs + simulationDeltaMs)
  const completed = elapsedMs === active.durationMs
  const paid = completed ? active.price : Math.floor(active.price * elapsedMs / active.durationMs)
  const debit = paid - active.paid
  if (wallet.balance < debit) return outcome(next, wallet, 'funds')
  const nextWallet = debit ? { ...wallet, balance: wallet.balance - debit } : wallet
  if (!completed) return outcome({ ...next, active: { ...active, elapsedMs, paid } }, nextWallet, 'progress')
  const category = getCivilianOrbitalPayloadInfo(active.type).category
  if (countsWithOrbitalCargo(account.counts, account.pendingCargo)[category] >= Number.MAX_SAFE_INTEGER) return outcome(ticked, wallet, 'count-limit')
  const cargo = [...(next.pendingCargo ?? []), active.type]
  const dispatch = cargo.length >= ORBITAL_CARGO_LIMIT || next.queue.length === 0
  return outcome({ ...next, active: null, counts: dispatch ? countsWithOrbitalCargo(next.counts, cargo) : next.counts,
    pendingCargo: dispatch ? [] : cargo, returnReadyAt: dispatch ? orbitalReturnDeadline(world.simulationTime) : next.returnReadyAt }, nextWallet,
  'completed', { owner: account.owner, matchId: account.matchId, type: active.type, sequence: active.sequence, price: active.price, cargo: dispatch ? cargo : [] })
}

/** Private receipt/progress view only for the authenticated owning party. */
export function projectOrbitalPurchaseAccount(account, binding, simulationTime = 0) {
  if (account?.scope !== SCOPE || !validMatch(account.matchId) || !validOwner(account.owner) || !sameBinding(account, binding)) return null
  return { owner: account.owner, matchId: account.matchId, counts: copyCounts(account.counts),
    returnReadyAt: account.returnReadyAt ?? 0, pendingCargo: [...(account.pendingCargo ?? [])], returnBlocked: isOrbitalReturnPending(account, simulationTime),
    returnRemainingMs: Math.max(0, (account.returnReadyAt ?? 0) - orbitalReturnClock(simulationTime)),
    lastSequence: account.lastSequence, lastOutcome: account.lastOutcome, paused: account.paused,
    queue: account.queue.map(item => ({ ...item })), active: account.active ? { ...account.active } : null }
}
