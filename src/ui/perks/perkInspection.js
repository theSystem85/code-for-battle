import { MULTIPLAYER_PARTY_IDS } from '../../config.js'
import { gameState } from '../../gameState.js'

export const normalizePerkInspectionOwner = owner => owner === 'player' ? 'player1' : owner

// This is a presentation gate, not a request for additional party data.
export function inspectableAiParty(owner, state = gameState) {
  const id = normalizePerkInspectionOwner(owner)
  if (state.shadowOfWarEnabled !== false || state.gameStarted !== true || state.gameOver || state.mapEditMode || state.replayMode || state.isSpectator ||
      id === normalizePerkInspectionOwner(state.humanPlayer || 'player1') || !MULTIPLAYER_PARTY_IDS.includes(id)) return null
  return state.partyStates?.find(party => normalizePerkInspectionOwner(party.partyId) === id && party.aiActive === true && party.owner === 'AI') || null
}

export function readAiPerkLedger(owner, state = gameState) {
  const party = inspectableAiParty(owner, state)
  if (!party) return null
  // Read only from existing local or host-snapshot state; never initialize a ledger.
  const ledger = state.perks?.owners?.[normalizePerkInspectionOwner(owner)]
  const earned = Number.isSafeInteger(ledger?.earned) ? ledger.earned : 0
  const spent = Number.isSafeInteger(ledger?.spent) ? ledger.spent : 0
  return { earned, spent, available: earned - spent, owned: Array.isArray(ledger?.owned) ? [...ledger.owned].sort() : [] }
}

export function inspectionPerkStatus(perk, ledger, centerOnline) {
  if (ledger.owned.includes(perk.id)) return { ok: false, reason: 'owned' }
  if (!centerOnline) return { ok: false, reason: perk.tree === 'research' ? 'noResearchCenter' : 'noCommandCenter' }
  const requirementsMet = perk.requires.all ? perk.requires.all.every(id => ledger.owned.includes(id)) : perk.requires.any.some(id => ledger.owned.includes(id))
  if (!requirementsMet) return { ok: false, reason: 'missingPrerequisite' }
  if (ledger.available < perk.cost) return { ok: false, reason: 'insufficientStars' }
  return { ok: true }
}
