// Own ordinary economy and service completion counts only. No opponent telemetry.
const SCOPE = 'ownOrdinaryEconomyServiceV1'
const PARTIES = ['player1', 'player2', 'player3', 'player4']
const types = Object.freeze({
  unit: new Set(['harvester', 'tankerTruck', 'ambulance', 'fireEngine', 'rescueHelicopter']),
  building: new Set(['powerPlant', 'oreRefinery', 'gasStation', 'hospital', 'vehicleWorkshop', 'fireDepartment'])
})
const safeCount = n => Number.isSafeInteger(n) && n >= 0
const seenByLedger = new WeakMap()

export function createScopedProductionLedger(owner) {
  return PARTIES.includes(owner) ? { scope: SCOPE, owner, unit: 0, building: 0 } : null
}

export function restoreScopedProductionLedger(value) {
  if (value?.scope !== SCOPE || !PARTIES.includes(value.owner) || !safeCount(value.unit) || !safeCount(value.building)) return null
  return { scope: SCOPE, owner: value.owner, unit: value.unit, building: value.building }
}

// Shared "ordinary local game path" gate: no replay (playback or recording), no
// map editor, no spectator, no connected human session, and the local party is
// human-controlled. Other parties must be plain local AI. Exported so the
// civilian orbital holdings ledger (FEAT-36d89a5c21d244fe85edf2ac2c19b292 /
// FEAT-c95624c1df0b4e4191cb9a3ac31edec0) uses the exact same contract.
export function isOrdinaryLocalGameScope(state) {
  const session = state?.multiplayerSession
  const own = state?.partyStates?.find(p => p.partyId === state.humanPlayer)
  return !state?.replayMode && !state?.replay?.recordingActive && !state?.mapEditMode && !state?.isSpectator &&
    (!session || (session.localRole === 'host' && session.isRemote !== true && session.status === 'idle')) &&
    own?.aiActive === false && own.localAutomationEnabled !== true && own.llmControlled !== true &&
    typeof own.owner === 'string' && own.owner.length > 0 && own.owner !== 'AI' &&
    state.partyStates.every(p => p.partyId === state.humanPlayer || (p.owner === 'AI' && p.aiActive === true && p.lastConnectedAt == null && !p.inviteToken && !p.shortCode))
}

const localScope = isOrdinaryLocalGameScope

export function serializeScopedProductionLedger(state) {
  return localScope(state) && state.scopedProductionLedger?.owner === state.humanPlayer ? restoreScopedProductionLedger(state.scopedProductionLedger) : null
}

export function recordScopedProductionCompletion(state, kind, entity) {
  const ledger = state?.scopedProductionLedger
  if (state?.gameStarted !== true || state.gameOver || state.localPlayerDefeated || !localScope(state) ||
    ledger?.scope !== SCOPE || ledger.owner !== state.humanPlayer || entity?.owner !== state.humanPlayer ||
    !types[kind]?.has(entity.type) || !(entity.health > 0) || !entity.id || typeof entity.id !== 'string' ||
    !safeCount(ledger[kind]) || ledger[kind] === Number.MAX_SAFE_INTEGER) return false
  let seen = seenByLedger.get(ledger)
  if (!seen) { seen = new Set(); seenByLedger.set(ledger, seen) }
  const key = kind + ':' + entity.id
  if (seen.has(key)) return false
  seen.add(key)
  ledger[kind]++
  return true
}

export function getScopedProductionStatistics(state) {
  if (!(state?.gameOver || state?.localPlayerDefeated) || !['victory', 'defeat'].includes(state.gameResult)) return null
  const ledger = serializeScopedProductionLedger(state)
  return ledger ? Object.freeze({ scope: SCOPE, ownUnits: ledger.unit, ownBuildings: ledger.building }) : null
}
