import { getStoredItem, removeStoredItem, setStoredItem } from '../storage/indexedDbStorage.js'

// FEAT-ad5a2cdb7e87491ca337bc8b618381fd: owner-local metadata only. Never include a game/host ID, URL, invite token,
// short code or peer ID in the save, this sidecar or exported data.
const SIDECAR_PREFIX = 'cfb-private-multiplayer-roster:'
const PARTY_PATTERN = /^player[1-4]$/
const localParty = value => value === 'player' ? 'player1' : value
const validParty = value => typeof value === 'string' && PARTY_PATTERN.test(value)
const validAlias = value => typeof value === 'string' && value.trim() !== '' && value.length <= 120 && value.trim() !== 'AI'
const sidecarKey = key => `${SIDECAR_PREFIX}${key}`

// The current host's roster is descriptive, not an authentication credential.
export function captureMultiplayerRoster(state, saveTime) {
  const hostParty = localParty(state?.humanPlayer)
  if (state?.replayMode || state?.multiplayerSession?.localRole !== 'host' || !validParty(hostParty) || (!Number.isSafeInteger(saveTime) || saveTime <= 0)) return null
  const seats = []
  const seen = new Set([hostParty])
  for (const party of state.partyStates || []) {
    if (!validParty(party.partyId) || seen.has(party.partyId) || party.aiActive !== false || !validAlias(party.owner) || !Number.isFinite(party.lastConnectedAt) || party.lastConnectedAt <= 0) continue
    seen.add(party.partyId)
    seats.push({ partyId: party.partyId, alias: party.owner.trim() })
  }
  if (!seats.length) return null
  return { version: 1, saveTime, hostParty, seats }
}

export function clearSavedMultiplayerRoster(saveKey) {
  removeStoredItem(sidecarKey(saveKey))
}

export function storeSavedMultiplayerRoster(saveKey, state, saveTime) {
  const roster = captureMultiplayerRoster(state, saveTime)
  if (roster) setStoredItem(sidecarKey(saveKey), JSON.stringify(roster))
  else clearSavedMultiplayerRoster(saveKey)
  return roster
}

export function readSavedMultiplayerRoster(saveKey, saveTime) {
  try {
    const roster = JSON.parse(getStoredItem(sidecarKey(saveKey)) || 'null')
    if (!Number.isSafeInteger(saveTime) || saveTime <= 0 || !roster || roster.version !== 1 || roster.saveTime !== saveTime || !validParty(roster.hostParty) || !Array.isArray(roster.seats) || roster.seats.length < 1 || roster.seats.length > 3) return null
    const seen = new Set([roster.hostParty])
    const seats = []
    for (const seat of roster.seats) {
      if (!validParty(seat?.partyId) || seen.has(seat.partyId) || !validAlias(seat.alias)) return null
      seen.add(seat.partyId)
      seats.push({ partyId: seat.partyId, alias: seat.alias.trim() })
    }
    return { version: 1, saveTime, hostParty: roster.hostParty, seats }
  } catch {
    return null
  }
}

// Until durable server-authorized rejoin is implemented, explicitly warn the
// owner before existing load logic would discard that private roster. Neither
// an imported file nor a client-supplied alias can authorize a restored lobby.
export function confirmFreshLoadForSavedRoster(roster, confirm) {
  if (!roster) return true
  const count = roster.seats.length
  return confirm(`This save has ${count} previous multiplayer guest ${count === 1 ? 'seat' : 'seats'}. Secure multiplayer resume is not available yet. Continue as a fresh solo session with new invitations, or cancel to keep your saved match?`) === true
}
