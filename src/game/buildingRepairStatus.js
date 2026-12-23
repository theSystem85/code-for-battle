// Informational projection of the existing repair lifecycle. Never advances it.
export const BUILDING_REPAIR_COOLDOWN_MS = 10000
const civilian = new Set(['constructionYard', 'powerPlant', 'oreRefinery', 'hospital', 'gasStation', 'vehicleFactory', 'vehicleWorkshop', 'fireDepartment'])
const states = new Set(['healthy', 'damaged', 'queued', 'queued_cooldown', 'active', 'paused_funds', 'paused_policy', 'finished', 'unknown_remote'])
const completed = new WeakSet()
const remote = new WeakMap()
let projectionGrant
const refs = new Map()
const validOwner = owner => /^player[1-4]$/.test(owner)
const ownCivilian = (building, owner) => building?.owner === owner && civilian.has(building.type) &&
  typeof building.id === 'string' && building.health > 0 && !building.isBeingSold
const isGuest = state => state.multiplayerSession?.isRemote && state.multiplayerSession.localRole === 'client'

export function markRepairCompleted(building) {
  completed.add(building)
}
export function readBuildingRepairStatus(state, building, now = state.simulationTime ?? 0) {
  if (!building || building.health <= 0 || building.isBeingSold) return { status: 'unavailable', cooldownSeconds: null }
  if (isGuest(state)) {
    const report = remote.get(state)
    return report?.instance === state.gameInstanceId && report?.party === state.humanPlayer
      ? report.rows.get(building.id) || { status: 'unknown_remote', cooldownSeconds: null }
      : { status: 'unknown_remote', cooldownSeconds: null }
  }
  const waiting = state.buildingsAwaitingRepair?.find(item => item.building === building)
  const active = state.buildingsUnderRepair?.find(item => item.building === building)
  if (waiting) {
    const last = Math.max(Number.isFinite(waiting.lastAttackedTime) ? waiting.lastAttackedTime : now - BUILDING_REPAIR_COOLDOWN_MS,
      Number.isFinite(building.lastAttackedTime) ? building.lastAttackedTime : -Infinity)
    const seconds = Math.max(0, Math.ceil((BUILDING_REPAIR_COOLDOWN_MS - (now - last)) / 1000))
    return { status: seconds > 0 ? 'queued_cooldown' : 'queued', cooldownSeconds: Math.min(10, seconds) }
  }
  if (active) return { status: active.paused ? 'paused_funds' : active.suspendedAt !== undefined ? 'paused_policy' : 'active', cooldownSeconds: null }
  return { status: building.health >= building.maxHealth ? completed.has(building) ? 'finished' : 'healthy' : 'damaged', cooldownSeconds: null }
}

// Recipient-specific snapshot extension, never included in the common broadcast.
export function makeOwnerRepairSnapshot(state, owner) {
  if (!validOwner(owner) || isGuest(state)) return []
  return (state.buildings || []).filter(building => ownCivilian(building, owner)).slice(0, 64).map(building => {
    const { status, cooldownSeconds } = readBuildingRepairStatus(state, building)
    return [building.id, status, cooldownSeconds]
  })
}
export function applyOwnerRepairSnapshot(state, owner, rows) {
  remote.delete(state)
  if (!isGuest(state) || owner !== state.humanPlayer || !validOwner(owner) || !Array.isArray(rows) || rows.length > 64) return
  const allowed = new Set((state.buildings || []).filter(building => ownCivilian(building, owner)).map(building => building.id))
  const result = new Map()
  for (const row of rows) {
    if (!Array.isArray(row) || row.length !== 3 || !allowed.has(row[0]) || !states.has(row[1]) ||
      !(row[2] === null || Number.isInteger(row[2]) && row[2] >= 0 && row[2] <= 10)) continue
    result.set(row[0], { status: row[1], cooldownSeconds: row[2] })
  }
  remote.set(state, { instance: state.gameInstanceId, party: owner, rows: result })
}

export function projectOwnRepairs(state, binding) {
  if (!binding?.contextGrant || binding.instance !== state?.gameInstanceId || binding.party !== state?.humanPlayer ||
    state.replayMode || state.mapEditMode || !validOwner(state.humanPlayer)) return null
  if (projectionGrant !== binding.contextGrant) { projectionGrant = binding.contextGrant; refs.clear() }
  const entries = (state.buildings || []).filter(building => ownCivilian(building, state.humanPlayer))
  const ids = new Set(entries.map(building => building.id))
  for (const id of refs.keys()) if (!ids.has(id)) refs.delete(id)
  const rows = entries.slice(0, 32).map(building => {
    if (!refs.has(building.id)) refs.set(building.id, 'm' + globalThis.crypto.randomUUID().replaceAll('-', '').slice(0, 24))
    const { status, cooldownSeconds } = readBuildingRepairStatus(state, building)
    return [refs.get(building.id), building.type, building.x, building.y, Math.round(building.health), Math.round(building.maxHealth), status, cooldownSeconds]
  })
  return { rows, truncated: entries.length > rows.length }
}
