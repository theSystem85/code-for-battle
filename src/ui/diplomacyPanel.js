import { gameState } from '../gameState.js'
import { selectedUnits } from '../inputHandler.js'
import { applyDiplomacyCommand, canOfferAlliance, DIPLOMACY_DEFAULTS, diplomacyOwner, diplomacyRelation } from '../game/diplomacy.js'
import { broadcastGameCommand, isHost } from '../network/commandBroadcast.js'
import { COMMAND_TYPES } from '../network/commandTypes.js'
import { recordReplayCommand } from '../replayCommandPrimitives.js'
import { isReplayInteractionLocked } from '../replaySystem.js'

function sendDiplomacyAction(payload) {
  if (isReplayInteractionLocked()) return
  const actor = diplomacyOwner(gameState.humanPlayer || 'player1')
  if (!isHost()) {
    if (payload.action !== 'settings') broadcastGameCommand(COMMAND_TYPES.DIPLOMACY, payload, actor)
  } else if (applyDiplomacyCommand(gameState, actor, payload)) {
    recordReplayCommand({ type: COMMAND_TYPES.DIPLOMACY, actor, payload })
    updateDiplomacyPanel()
  }
}

function partyName(id) {
  const party = gameState.partyStates?.find(candidate => candidate.partyId === id)
  return party?.owner !== 'AI' && party?.owner || 'Player ' + id.slice(-1)
}

let controls
let message
let offer
let accept
let decline
let lastSelectedParty
let lastIncomingParty
let lastStatus

export function updateDiplomacyPanel() {
  if (!controls) {
    controls = document.getElementById('diplomacyControls')
    if (!controls) return
    message = document.getElementById('diplomacyMessage')
    offer = document.getElementById('diplomacyOffer')
    accept = document.getElementById('diplomacyAccept')
    decline = document.getElementById('diplomacyDecline')
    offer.addEventListener('click', () => sendDiplomacyAction({ action: 'offer', party: lastSelectedParty }))
    accept.addEventListener('click', () => sendDiplomacyAction({ action: 'accept', party: lastIncomingParty }))
    decline.addEventListener('click', () => sendDiplomacyAction({ action: 'decline', party: lastIncomingParty }))
  }
  const enabled = gameState.gameStarted && !gameState.gameOver && !gameState.mapEditMode && !gameState.isSpectator && !isReplayInteractionLocked()
  const actor = diplomacyOwner(gameState.humanPlayer || 'player1')
  const selected = selectedUnits.length === 1 ? selectedUnits[0] : null
  let selectedParty
  let incomingParty
  if (enabled && selected?.type === 'constructionYard' && selected.health > 0) {
    const owner = diplomacyOwner(selected.owner || selected.id)
    if (actor !== owner) selectedParty = owner
  }
  if (enabled && gameState.diplomacy?.pendingCount) {
    for (const key in gameState.diplomacy.relations) {
      const relation = gameState.diplomacy.relations[key]
      if (relation.status === 'pending' && relation.to === actor) {
        incomingParty = relation.from
        break
      }
    }
  }
  const status = incomingParty ? 'incoming' : selectedParty && (
    diplomacyRelation(gameState, actor, selectedParty)?.status ||
    (canOfferAlliance(gameState, actor, selectedParty) ? 'eligible' : undefined)
  )
  if (status === lastStatus && selectedParty === lastSelectedParty && incomingParty === lastIncomingParty) return
  lastStatus = status
  lastSelectedParty = selectedParty
  lastIncomingParty = incomingParty
  controls.hidden = !status
  offer.hidden = status !== 'eligible'
  accept.hidden = decline.hidden = status !== 'incoming'
  if (status === 'incoming') message.textContent = partyName(incomingParty) + ' offers an alliance'
  else if (status === 'eligible') message.textContent = partyName(selectedParty) + ' · 100% mutual diplomacy'
  else if (status === 'allied') message.textContent = 'Allied with ' + partyName(selectedParty)
  else if (status === 'pending') message.textContent = 'Alliance offer sent to ' + partyName(selectedParty)
  else if (status === 'declined') message.textContent = 'Alliance offer declined'
}

export function refreshDiplomacySettings(modal) {
  const group = modal.querySelector('#diplomacySettings')
  if (!group) return
  group.disabled = !isHost() || isReplayInteractionLocked()
  const settings = gameState.diplomacy?.settings || DIPLOMACY_DEFAULTS
  group.querySelector('#diplomacyBreakup').value = settings.breakupThreshold
  group.querySelector('#diplomacyDamageRate').value = settings.pointsPer100Damage
}

export function initDiplomacySettings(modal) {
  const group = modal.querySelector('#diplomacySettings')
  group?.addEventListener('change', () => {
    const breakup = group.querySelector('#diplomacyBreakup')
    const damage = group.querySelector('#diplomacyDamageRate')
    if (breakup.checkValidity() && damage.checkValidity()) {
      sendDiplomacyAction({
        action: 'settings',
        settings: { breakupThreshold: breakup.valueAsNumber, pointsPer100Damage: damage.valueAsNumber }
      })
    }
    refreshDiplomacySettings(modal)
  })
}
