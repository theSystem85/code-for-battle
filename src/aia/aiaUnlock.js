// AIA unlock evaluation: the assistant is only available while the player
// owns a completed, living, grid-connected and powered AI Center.
//
// Canonical TODO: FEAT-13b637dcecd34cd18c1e5dcdd363d411 (see specs/aia-player-assistant.md).
//
// Pure state reader: no game-state mutation, no DOM, no network. The existing
// `aiCenter` building type is reused as-is; its military/gameplay functions
// are untouched and no duplicate building is introduced.

import { isOrdinaryCivilianBuildingOperational } from '../game/buildingPowerDisconnect.js'

export const AIA_LOCK_REASON = Object.freeze({
  NO_CENTER: 'no-center',
  UNDER_CONSTRUCTION: 'under-construction',
  DESTROYED: 'destroyed',
  DISCONNECTED: 'disconnected',
  INSUFFICIENT_POWER: 'insufficient-power'
})

export function normalizeAiaOwner(owner) {
  return owner === 'player' ? 'player1' : owner
}

export function resolveAiaOwnParty(state) {
  const party = normalizeAiaOwner(state?.humanPlayer)
  return typeof party === 'string' && /^player[1-4]$/.test(party) ? party : null
}

/**
 * Net electricity available to the player's own grid, in MW.
 * Prefers the per-owner grid table maintained by updatePowerSupply and falls
 * back to the legacy player totals for older states.
 */
export function resolveAiaOwnPowerNet(state, ownPartyId) {
  const byOwner = state?.powerSupplyByOwner
  if (byOwner && typeof byOwner === 'object') {
    const direct = byOwner[ownPartyId]
    if (Number.isFinite(direct)) return direct
    const legacy = ownPartyId === 'player1' ? byOwner.player : undefined
    if (Number.isFinite(legacy)) return legacy
  }
  const supply = state?.playerPowerSupply ?? state?.powerSupply
  return Number.isFinite(supply) ? supply : 0
}

function isLivingCenter(building) {
  return Boolean(building && building.health > 0 && !building.isBeingSold)
}

function isCompletedCenter(building) {
  return Boolean(building && building.constructionFinished !== false)
}

/**
 * Evaluate the AIA unlock state for the player's own party.
 *
 * @param {object} state game state (read-only)
 * @returns {{ unlocked: boolean, reason: string|null, centerCount: number, powerNet: number }}
 */
export function evaluateAiaUnlock(state) {
  const ownPartyId = resolveAiaOwnParty(state)
  if (!ownPartyId) {
    return { unlocked: false, reason: AIA_LOCK_REASON.NO_CENTER, centerCount: 0, powerNet: 0 }
  }

  const buildings = Array.isArray(state?.buildings) ? state.buildings : []
  let centerCount = 0
  let completedLiving = 0
  let connectedCompleted = 0
  let destroyed = 0

  for (const building of buildings) {
    if (!building || building.type !== 'aiCenter') continue
    if (normalizeAiaOwner(building.owner) !== ownPartyId) continue
    centerCount += 1
    if (!isLivingCenter(building)) {
      destroyed += 1
      continue
    }
    if (!isCompletedCenter(building)) continue
    completedLiving += 1
    if (building.powerDisconnected !== true && isOrdinaryCivilianBuildingOperational(building)) {
      connectedCompleted += 1
    }
  }

  const powerNet = resolveAiaOwnPowerNet(state, ownPartyId)

  if (centerCount === 0) {
    return { unlocked: false, reason: AIA_LOCK_REASON.NO_CENTER, centerCount, powerNet }
  }
  if (destroyed > 0 && completedLiving === 0) {
    return { unlocked: false, reason: AIA_LOCK_REASON.DESTROYED, centerCount, powerNet }
  }
  if (completedLiving === 0) {
    return { unlocked: false, reason: AIA_LOCK_REASON.UNDER_CONSTRUCTION, centerCount, powerNet }
  }
  if (connectedCompleted === 0) {
    return { unlocked: false, reason: AIA_LOCK_REASON.DISCONNECTED, centerCount, powerNet }
  }
  if (powerNet < 0) {
    return { unlocked: false, reason: AIA_LOCK_REASON.INSUFFICIENT_POWER, centerCount, powerNet }
  }
  return { unlocked: true, reason: null, centerCount, powerNet }
}

export function describeAiaLockReason(reason) {
  switch (reason) {
    case AIA_LOCK_REASON.UNDER_CONSTRUCTION:
      return 'Your AI Center is still under construction.'
    case AIA_LOCK_REASON.DESTROYED:
      return 'Your AI Center was destroyed or is being sold. Rebuild it to restore AIA.'
    case AIA_LOCK_REASON.DISCONNECTED:
      return 'Your AI Center is disconnected from the power grid or unavailable.'
    case AIA_LOCK_REASON.INSUFFICIENT_POWER:
      return 'Your power grid cannot supply the AI Center. Build or restore power plants.'
    case AIA_LOCK_REASON.NO_CENTER:
    default:
      return 'AIA unlocks once you own a completed, powered AI Center.'
  }
}
