export const DIPLOMACY_DEFAULTS = Object.freeze({ breakupThreshold: 50, pointsPer100Damage: 10 })
const PARTY_IDS = ['player1', 'player2', 'player3', 'player4']
const STARTING_SCORE = 5000
const MAX_SCORE = 10000

export function diplomacyOwner(owner) {
  return owner === 'player' ? 'player1' : owner
}

export function diplomacyPartyIds(state) {
  return PARTY_IDS.filter(id => hasParty(state, id))
}

function hasParty(state, id) {
  if (state.partyStates?.length) {
    for (const party of state.partyStates) {
      if (diplomacyOwner(party.partyId) === id) return true
    }
    return false
  }
  return PARTY_IDS.indexOf(id) < (state.playerCount || 2)
}

export function createDiplomacy(settings) {
  return {
    settings: normalizeSettings(settings),
    scores: {},
    relations: {},
    allianceCount: 0,
    pendingCount: 0
  }
}

function normalizeSettings(settings) {
  return {
    breakupThreshold: setting(settings?.breakupThreshold, 'breakupThreshold', 1, 99),
    pointsPer100Damage: setting(settings?.pointsPer100Damage, 'pointsPer100Damage', 1, 100)
  }
}

function setting(value, key, min, max) {
  return Number.isInteger(value) && value >= min && value <= max ? value : DIPLOMACY_DEFAULTS[key]
}

function pair(a, b) {
  return a < b ? a + ':' + b : b + ':' + a
}

export function areAllied(state, a, b) {
  const relations = state?.diplomacy?.relations
  if (!relations || state.diplomacy.allianceCount === 0 || !a || !b) return false
  a = diplomacyOwner(a)
  b = diplomacyOwner(b)
  return a !== b && relations[pair(a, b)]?.status === 'allied'
}

export function diplomacyScore(state, observer, subject) {
  return (state.diplomacy?.scores[observer + ':' + subject] ?? STARTING_SCORE) / 100
}

export function diplomacyRelation(state, a, b) {
  return state.diplomacy?.relations[pair(a, b)]
}

export function canOfferAlliance(state, a, b) {
  const relation = diplomacyRelation(state, a, b)
  return a !== b && !relation && diplomacyScore(state, a, b) === 100 && diplomacyScore(state, b, a) === 100
}

function reevaluateRelation(state, a, b) {
  const diplomacy = state.diplomacy
  const key = pair(a, b)
  const relation = diplomacy.relations[key]
  if (!relation) return
  const floor = relation.status === 'allied' ? diplomacy.settings.breakupThreshold : 100
  if (diplomacyScore(state, a, b) >= floor && diplomacyScore(state, b, a) >= floor) return
  // A declined offer can be made again after trust drops and is rebuilt.
  if (relation.status === 'allied') diplomacy.allianceCount--
  if (relation.status === 'pending') diplomacy.pendingCount--
  delete diplomacy.relations[key]
}

export function recordDiplomacyDamage(state, shooter, target, amount) {
  if (!state.gameStarted || state.gameOver || state.mapEditMode || !(amount > 0) || !shooter || !target) return
  const attacker = diplomacyOwner(shooter.owner)
  const victim = diplomacyOwner(target.owner || (target.type === 'constructionYard' ? target.id : null))
  if (attacker === victim || !PARTY_IDS.includes(attacker) || !PARTY_IDS.includes(victim)) return
  const diplomacy = state.diplomacy ??= createDiplomacy()
  // Cap overkill at the target's remaining HP before this event.
  const damage = Math.min(amount, Math.max(0, target.health + amount))
  const points = Math.round(damage * diplomacy.settings.pointsPer100Damage)
  if (points <= 0) return
  // Score everyone against the relationships that existed when the hit landed.
  for (const observer of PARTY_IDS) {
    if (observer === attacker || !hasParty(state, observer)) continue
    const key = observer + ':' + attacker
    const previous = diplomacy.scores[key] ?? STARTING_SCORE
    const delta = observer === victim || areAllied(state, observer, victim) ? -points : points
    const next = Math.max(0, Math.min(MAX_SCORE, previous + delta))
    if (next === previous) continue
    diplomacy.scores[key] = next
  }
  for (const observer of PARTY_IDS) {
    if (observer !== attacker) reevaluateRelation(state, observer, attacker)
  }
}

function resolveOffer(state, from, to, accept) {
  const diplomacy = state.diplomacy
  diplomacy.pendingCount--
  diplomacy.relations[pair(from, to)] = { status: accept ? 'allied' : 'declined', from, to }
  if (accept) diplomacy.allianceCount++
}

export function applyDiplomacyCommand(state, actor, payload) {
  actor = diplomacyOwner(actor)
  if (!payload || !state.gameStarted || state.gameOver || state.mapEditMode) return false
  const parties = diplomacyPartyIds(state)
  if (!parties.includes(actor) || state.defeatedPlayers?.has(actor)) return false
  if (payload.action === 'settings') {
    const diplomacy = state.diplomacy ??= createDiplomacy()
    diplomacy.settings = normalizeSettings(payload.settings)
    for (let i = 1; i < parties.length; i++) {
      for (let j = 0; j < i; j++) reevaluateRelation(state, parties[i], parties[j])
    }
    return true
  }
  const other = payload.party
  if (actor === other || !parties.includes(other) || state.defeatedPlayers?.has(other)) return false
  const diplomacy = state.diplomacy ??= createDiplomacy()
  if (payload.action === 'offer' && canOfferAlliance(state, actor, other)) {
    diplomacy.pendingCount++
    diplomacy.relations[pair(actor, other)] = { status: 'pending', from: actor, to: other }
    return true
  }
  const relation = diplomacyRelation(state, actor, other)
  if (relation?.status !== 'pending' || relation.to !== actor ||
      (payload.action !== 'accept' && payload.action !== 'decline')) return false
  resolveOffer(state, other, actor, payload.action === 'accept')
  return true
}

export function resolveAiAllianceOffers(state, buildings) {
  const diplomacy = state.diplomacy
  if (!diplomacy?.pendingCount) return
  for (const key in diplomacy.relations) {
    const relation = diplomacy.relations[key]
    if (relation.status !== 'pending') continue
    const { from, to } = relation
    const party = state.partyStates?.find(candidate => candidate.partyId === to)
    if (to === diplomacyOwner(state.humanPlayer || 'player1') || party?.aiActive === false) continue
    const sharedRival = buildings.some(building => {
      const owner = diplomacyOwner(building.owner || building.id)
      return building.type === 'constructionYard' && building.health > 0 &&
        PARTY_IDS.includes(owner) && owner !== from && owner !== to &&
        !areAllied(state, from, owner) && !areAllied(state, to, owner)
    })
    resolveOffer(state, from, to, sharedRival)
  }
}

export function canShareDiplomacyVictory(state, parties) {
  if (!state.diplomacy?.allianceCount || parties.length < 2) return false
  for (let i = 1; i < parties.length; i++) {
    for (let j = 0; j < i; j++) {
      if (!areAllied(state, parties[i], parties[j])) return false
    }
  }
  return true
}
