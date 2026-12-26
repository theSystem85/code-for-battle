import { hasOperationalBuilding, hasOperationalResearchFacility } from '../production/researchCenterRequirements.js'
import { gameState } from '../gameState.js'
import { RESEARCH_PERKS } from './researchCatalog.js'
import { CAPSTONE_PERK_ID, PERKS, START_PERK_BY_VARIANT, getPerk } from './perkCatalog.js'
import { setStarGrantListener, setTurretVeterancyGate } from '../game/veterancy.js'

const listeners = new Set()
const policyCache = new WeakMap()
const normalizeOwner = owner => owner === 'player' ? 'player1' : owner
function state() {
  if (!gameState.perks || typeof gameState.perks !== 'object') gameState.perks = { automationPerkMode: 'required', owners: {} }
  gameState.perks.owners ||= {}
  return gameState.perks
}
function mutableLedger(ownerId) {
  const owner = normalizeOwner(ownerId)
  const owners = state().owners
  if (!owners[owner]) owners[owner] = { earned: 0, spent: 0, owned: [], log: [] }
  return owners[owner]
}
function notify() { for (const listener of listeners) listener() }
export function getPerkLedger(ownerId) {
  const value = mutableLedger(ownerId)
  return { earned: value.earned, spent: value.spent, available: value.earned - value.spent, owned: [...value.owned].sort() }
}
export function ownsPerk(ownerId, perkId) { return getAutomationPerkMode() === 'allUnlocked' || mutableLedger(ownerId).owned.includes(perkId) }
function isLivingCommandCenter(building) {
  return building?.type === 'commandCenter' && building.health > 0 && !building.isBeingSold
}

export function hasLivingCommandCenter(ownerId) {
  const owner = normalizeOwner(ownerId)
  return (gameState.buildings || []).some(building => isLivingCommandCenter(building) && normalizeOwner(building.owner) === owner)
}

// The simulation indexes Command Centers once per tick for per-entity checks.
const commandCenters = new Map()
let commandCenterIndexActive = false

export function beginCommandCenterTick() {
  commandCenters.clear()
  for (const building of gameState.buildings || []) {
    if (!isLivingCommandCenter(building)) continue
    const owner = normalizeOwner(building.owner)
    commandCenters.set(owner, building)
  }
  commandCenterIndexActive = true
}

export function endCommandCenterTick() {
  commandCenterIndexActive = false
}

function commandCenterOnline(ownerId) {
  if (!commandCenterIndexActive) return hasLivingCommandCenter(ownerId)
  const owner = normalizeOwner(ownerId)
  const building = commandCenters.get(owner)
  if (!building || isLivingCommandCenter(building)) return Boolean(building)
  const replacement = gameState.buildings.find(item => isLivingCommandCenter(item) && normalizeOwner(item.owner) === owner)
  commandCenters.set(owner, replacement)
  return Boolean(replacement)
}

export function hasCommandLink(ownerId) {
  return globalThis.__AUTOMATION_PERK_MODE__ === 'allUnlocked' || commandCenterOnline(ownerId)
}

export function ownsPurchasedPerk(ownerId, perkId) {
  return state().owners[normalizeOwner(ownerId)]?.owned.includes(perkId) === true
}

export function isPurchasedCommandPerkActive(ownerId, perkId) {
  return commandCenterOnline(ownerId) && ownsPurchasedPerk(ownerId, perkId)
}

export function isCommandPerkActive(ownerId, perkId) {
  return hasCommandLink(ownerId) && ownsPerk(ownerId, perkId)
}

export function hasRequiredPerks(ownerId, perkIds) {
  for (const perkId of perkIds) if (!ownsPerk(ownerId, perkId)) return false
  return true
}
export function hasLivingResearchCenter(ownerId) {
  return hasOperationalResearchFacility(gameState.buildings || [], 'technologyResearchCenter', ownerId)
}
export function ownsResearchPerk(ownerId, perkId) {
  return getPerk(perkId)?.tree === 'research' && mutableLedger(ownerId).owned.includes(perkId)
}
export function canPurchasePerk(ownerId, perkId) {
  const perk = getPerk(perkId)
  if (!perk) return { ok: false, reason: 'unknown' }
  const ledger = mutableLedger(ownerId)
  if (ledger.owned.includes(perkId)) return { ok: false, reason: 'owned' }
  if (perk.tree === 'research') {
    if (!hasLivingResearchCenter(ownerId)) return { ok: false, reason: 'noResearchCenter' }
  } else if (!hasLivingCommandCenter(ownerId)) return { ok: false, reason: 'noCommandCenter' }
  const requirementsMet = perk.requires.all ? perk.requires.all.every(id => ledger.owned.includes(id)) : perk.requires.any.some(id => ledger.owned.includes(id))
  if (!requirementsMet) return { ok: false, reason: 'missingPrerequisite' }
  if (ledger.earned - ledger.spent < perk.cost) return { ok: false, reason: 'insufficientStars' }
  return { ok: true }
}
export function applyPerkPurchase(ownerId, perkId, expectedCost = getPerk(perkId)?.cost) {
  const perk = getPerk(perkId)
  if (!perk || expectedCost !== perk.cost) return { ok: false, reason: 'unknown' }
  const result = canPurchasePerk(ownerId, perkId)
  if (!result.ok) return result
  const ledger = mutableLedger(ownerId)
  ledger.spent += perk.cost
  ledger.owned.push(perk.id)
  if (perk.lane === 'start') for (const included of PERKS.filter(item => item.auto && item.requires.all?.includes(perk.id))) if (!ledger.owned.includes(included.id)) ledger.owned.push(included.id)
  ledger.owned.sort()
  ledger.log.push({ tick: gameState.frameCount || 0, perkId, cost: perk.cost })
  notify()
  return { ok: true }
}
export async function requestPerkPurchase(perkId) {
  const actorId = normalizeOwner(gameState.humanPlayer || 'player1')
  const expectedCost = getPerk(perkId)?.cost
  // A connected host also has isRemote=true. Only the guest submits a request
  // without applying the local ledger; the host owns authoritative purchases.
  const remote = Boolean(gameState.multiplayerSession?.isRemote && gameState.multiplayerSession.localRole !== 'host')
  const payload = { actorId, perkId, expectedCost }
  const result = remote ? { ok: true } : applyPerkPurchase(actorId, perkId, expectedCost)
  if (!result.ok) return result
  const { COMMAND_TYPES } = await import('../network/commandTypes.js')
  if (!remote) {
    const { recordReplayCommand } = await import('../replayCommandPrimitives.js')
    recordReplayCommand({ type: COMMAND_TYPES.PERK_PURCHASE, payload })
  }
  if (gameState.multiplayerSession) {
    const { broadcastGameCommand } = await import('../network/commandBroadcast.js')
    broadcastGameCommand(COMMAND_TYPES.PERK_PURCHASE, payload, actorId)
  }
  return result
}
export function grantPerkStars(entity, count) {
  if (!entity || !Number.isSafeInteger(count) || count <= 0) return
  adjustPerkStars(entity.owner, count)
}
export function adjustPerkStars(ownerId, delta) {
  if (!Number.isSafeInteger(delta) || delta === 0) return 0
  const ledger = mutableLedger(ownerId)
  const adjustment = delta < 0
    ? Math.max(delta, -Math.max(0, ledger.earned - ledger.spent))
    : Math.min(delta, Number.MAX_SAFE_INTEGER - ledger.earned)
  if (!adjustment) return 0
  ledger.earned += adjustment
  notify()
  return adjustment
}
export const getAutomationPerkMode = () => globalThis.__AUTOMATION_PERK_MODE__ === 'allUnlocked' || state().automationPerkMode === 'allUnlocked' ? 'allUnlocked' : 'required'
export function setAutomationPerkMode(mode) {
  if (mode !== 'required' && mode !== 'allUnlocked') throw new TypeError('Invalid automation perk mode')
  if (getAutomationPerkMode() !== mode) { state().automationPerkMode = mode; notify() }
}
export function unlockAllPerks(ownerId) {
  const ledger = mutableLedger(ownerId)
  const added = [...PERKS, ...RESEARCH_PERKS].filter(perk => !ledger.owned.includes(perk.id))
  if (!added.length) return
  ledger.owned.push(...added.map(perk => perk.id))
  ledger.owned.sort()
  notify()
}

function grantingPerks(variant, kind, id, option) {
  const perks = PERKS.filter(perk => perk.variant === variant)
  if (kind === 'condition') return perks.filter(perk => perk.unlocks.conditions.includes(id))
  const effectPerks = perks.filter(perk => perk.unlocks.effects.includes(id))
  const optionPerks = perks.filter(perk => perk.unlocks.options.some(entry => entry.effect === id))
  if (kind === 'effect') return [...effectPerks, ...optionPerks]
  // A command parameter without its own perk is included in the command's grant.
  if (!optionPerks.length) return effectPerks
  return optionPerks.filter(perk => perk.unlocks.options.some(entry => entry.effect === id && entry.values.includes(option)))
}

export function isItemUnlocked(ownerId, variant, kind, id, option) {
  if (getAutomationPerkMode() === 'allUnlocked') return true
  if (!ownsPerk(ownerId, START_PERK_BY_VARIANT[variant])) return false
  return grantingPerks(variant, kind, id, option).some(perk => ownsPerk(ownerId, perk.id))
}

export function getItemUnlockPerk(variant, kind, id, option) {
  return grantingPerks(variant, kind, id, option)[0] || getPerk(START_PERK_BY_VARIANT[variant])
}
export function getPolicyLock(ownerId, policy) {
  if (!hasCommandLink(ownerId)) return 'needs an operational Command Center'
  const missing = [...requiredPerksForPolicy(policy)].find(id => !ownsPerk(ownerId, id))
  const perk = getPerk(missing)
  return perk ? `needs ${perk.name} (${perk.cost}★)` : null
}
function visitCondition(condition, required, variant) {
  if (!condition) return
  if (condition.type === 'and' || condition.type === 'or') for (const child of condition.of || []) visitCondition(child, required, variant)
  else if (condition.type === 'not') visitCondition(condition.of, required, variant)
  else {
    const id = condition.type === 'compare' ? condition.field : condition.type === 'check' ? condition.check : condition.type
    const perk = PERKS.find(item => item.variant === variant && item.unlocks.conditions.includes(id))
    if (perk) required.add(perk.id)
  }
}
export function requiredPerksForPolicy(policy) {
  if (!policy || typeof policy !== 'object') return new Set()
  if (policyCache.has(policy)) return policyCache.get(policy)
  const required = new Set([START_PERK_BY_VARIANT[policy.variant]])
  for (const state of policy.states || []) {
    const effect = state.effect || state.do
    if (effect) {
      for (const perk of PERKS) {
        if (perk.variant === policy.variant && (perk.unlocks.effects.includes(effect.type) ||
          perk.unlocks.options.some(option => option.effect === effect.type && option.values.includes(effect[option.param])))) {
          required.add(perk.id)
        }
      }
    }
    for (const transition of state.transitions || []) { visitCondition(transition.when, required, policy.variant); visitCondition(transition.until, required, policy.variant) }
  }
  policyCache.set(policy, required)
  return required
}
export function subscribePerks(listener) { listeners.add(listener); return () => listeners.delete(listener) }
export function exportPerkState() {
  return JSON.parse(JSON.stringify(state()))
}
function restoreStarCount(count) {
  const value = Math.trunc(Number(count))
  return Number.isSafeInteger(value) ? Math.max(0, value) : 0
}
export function restorePerkState(payload) {
  gameState.perks = { automationPerkMode: payload?.automationPerkMode === 'allUnlocked' ? 'allUnlocked' : 'required', owners: {} }
  for (const [owner, value] of Object.entries(payload?.owners || {})) {
    if (!value || (owner === 'player' && payload.owners.player1)) continue
    const owned = new Set((Array.isArray(value.owned) ? value.owned : []).filter(id => getPerk(id)))
    for (const perk of PERKS) {
      if (perk.auto && perk.requires.all.some(id => getPerk(id)?.lane === 'start' && owned.has(id))) owned.add(perk.id)
    }
    gameState.perks.owners[normalizeOwner(owner)] = {
      earned: restoreStarCount(value.earned),
      spent: restoreStarCount(value.spent),
      owned: [...owned].sort(),
      log: Array.isArray(value.log) ? value.log.map(item => ({ ...item })) : []
    }
  }
  notify()
}
export function resetPerkState(mode = globalThis.__AUTOMATION_PERK_MODE__) {
  restorePerkState({ automationPerkMode: mode })
}
export function getPerkStateHash() {
  const text = JSON.stringify(exportPerkState())
  let hash = 2166136261
  for (let index = 0; index < text.length; index++) hash = Math.imul(hash ^ text.charCodeAt(index), 16777619) >>> 0
  return hash
}
setStarGrantListener((entity, count) => {
  const bonus = entity?.type !== 'harvester' && hasOperationalBuilding(gameState.buildings, 'aiCenter', entity?.owner) ? 1 : 0
  grantPerkStars(entity, count + bonus)
})
setTurretVeterancyGate(ownerId => isCommandPerkActive(ownerId, CAPSTONE_PERK_ID))
