// BUG-791f9f105b3f4578937e261e146aca4a: private UI notices travel only from
// the authoritative host to the session that owns their source. No simulation
// commands, arbitrary message text, opponent identifiers or coordinates travel here.
export const OWNER_NOTIFICATION_TYPE = 'owner-ui-notification'
const assetValue = value => Boolean(value && Object.keys(value).length === 3 && ['unit', 'building', 'factory'].includes(value.kind) &&
  typeof value.type === 'string' && /^[A-Za-z0-9_-]{1,48}$/.test(value.type) && typeof value.id === 'string' && value.id.length > 0 && value.id.length <= 160)
const kinds = Object.freeze({
  assetLost: {
    acceptsSource: source => Boolean(source.type && source.id),
    acceptsValue: assetValue,
    message: value => `Own ${value.type} lost`,
    duration: 4500
  },
  assetDamage: {
    acceptsSource: source => Boolean(source.type && source.id),
    acceptsValue: assetValue,
    message: value => `Own ${value.type} is under attack!`,
    duration: 4500
  },
  harvesterPromotion: {
    acceptsSource: source => source.type === 'harvester',
    acceptsValue: value => Number.isInteger(value) && value >= 1 && value <= 3,
    message: value => `Harvester promoted to XP level ${value}`,
    duration: 5000
  },
  harvesterWarning: {
    acceptsSource: source => source.type === 'harvester',
    acceptsValue: value => value === null,
    message: () => 'Harvester is under attack!',
    duration: 4500
  },
  repairFunds: {
    acceptsSource: source => Boolean(source.type && Number.isFinite(source.maxHealth)),
    acceptsValue: value => value === null,
    message: () => 'Repair paused: not enough money.',
    duration: 3000
  }
})

let transmit = null
let sequence = 0
const harvesterWarningTimes = new WeakMap()
const remoteDamageTimes = new WeakMap()

export function registerOwnerNotificationTransport(sender) {
  transmit = sender
}

function lookupKind(kind) {
  return typeof kind === 'string' && Object.hasOwn(kinds, kind) ? kinds[kind] : null
}

export function sendOwnerNotificationToMonitor(monitor, partyId, payload) {
  const session = monitor?.activeSession
  if (monitor?.partyId !== partyId || session?.partyId !== partyId || payload.partyId !== partyId || session.dataChannel?.readyState !== 'open') return false
  session.sendHostStatus(payload)
  return true
}

export function relayOwnerNotification(state, source, kind, value = null) {
  const descriptor = lookupKind(kind)
  const owner = source?.owner
  if (!descriptor || !owner || !descriptor.acceptsSource(source) || !descriptor.acceptsValue(value)) return false
  if ((kind === 'assetLost' || kind === 'assetDamage') && (value.id !== source.id || value.type !== source.type)) return false
  if (state.replayMode || state.multiplayerSession?.localRole !== 'host' || owner === state.humanPlayer) return false
  const party = state.partyStates?.find(candidate => candidate.partyId === owner)
  if (!party || party.aiActive !== false || !transmit) return false
  return transmit(owner, { type: OWNER_NOTIFICATION_TYPE, partyId: owner, sequence: ++sequence, kind, value }) === true
}

// Throttle the existing generic warning independently for each remote owner.
// This helper carries only the fixed UI notice; it does not detect events.
export function relayOwnerHarvesterWarning(state, source, now, cooldown) {
  if (!state || !source?.owner || !Number.isFinite(now) || !Number.isFinite(cooldown) || cooldown < 0) return false
  let times = harvesterWarningTimes.get(state)
  const previous = times?.get(source.owner)
  if (Number.isFinite(previous) && now >= previous && now - previous < cooldown) return false
  if (!relayOwnerNotification(state, source, 'harvesterWarning')) return false
  if (!times) {
    times = new Map()
    harvesterWarningTimes.set(state, times)
  }
  times.set(source.owner, now)
  return true
}

// Reuse the owner-addressed UI channel, never send attacker data or positions.
export function relayOwnerAssetNotice(state, source, kind, sourceKind, now = 0) {
  if (!source || !['assetLost', 'assetDamage'].includes(kind)) return false
  if (kind === 'assetDamage') {
    const previous = remoteDamageTimes.get(source)
    if (Number.isFinite(previous) && now >= previous && now - previous < 8000) return false
  }
  const value = { kind: sourceKind, type: source.type, id: source.id }
  const sent = relayOwnerNotification(state, source, kind, value)
  if (sent && kind === 'assetDamage') remoteDamageTimes.set(source, now)
  return sent
}

// A fresh receiver belongs to one invite channel. WebRTC delivers this channel
// in order; an increasing sequence drops duplicate/stale notices without an
// unbounded event history or any additional work on the simulation tick.
export function createOwnerNotificationReceiver(partyId, state, showNotification) {
  let lastSequence = 0
  return payload => {
    if (!payload || payload.type !== OWNER_NOTIFICATION_TYPE || !partyId || payload.partyId !== partyId || partyId !== state.humanPlayer) return false
    if (state.replayMode || !state.multiplayerSession?.isRemote || state.multiplayerSession.localRole !== 'client' || state.multiplayerSession.status !== 'connected') return false
    if (Object.keys(payload).length !== 5 || !Number.isSafeInteger(payload.sequence) || payload.sequence <= lastSequence) return false
    const descriptor = lookupKind(payload.kind)
    if (!descriptor || !descriptor.acceptsValue(payload.value)) return false
    let ownerEvent = null
    if (state.gameInstanceId) {
      const value = payload.value
      if (payload.kind === 'assetLost' || payload.kind === 'assetDamage') {
        const list = value.kind === 'unit' ? state.units : value.kind === 'factory' ? state.factories : state.buildings
        const local = list?.find(item => item.id === value.id)
        if (local && (local.owner !== state.humanPlayer || local.type !== value.type)) return false
        ownerEvent = { state, kind: payload.kind, source: local, sourceKind: value.kind, sourceType: value.type, sourceId: value.id }
      } else ownerEvent = { state, kind: payload.kind, sourceType: payload.kind.startsWith('harvester') ? 'harvester' : null, value }
    }
    lastSequence = payload.sequence
    if (ownerEvent) showNotification(descriptor.message(payload.value), descriptor.duration, { ownerEvent })
    else showNotification(descriptor.message(payload.value), descriptor.duration)
    return true
  }
}
