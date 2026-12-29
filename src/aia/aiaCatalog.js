// Finite, bounded AIA topic and action catalog.
//
// Canonical TODO: FEAT-13b637dcecd34cd18c1e5dcdd363d411 (see specs/aia-player-assistant.md).
//
// The model may only ever select from these finite ids. Everything else in a
// model response is discarded. No action here carries coordinates, entity
// ids, weapon, targeting, movement or combat semantics: every entry is an
// ordinary economy/management/service/UI capability that the client resolves
// and revalidates against the player's own live state at click time.
export const AIA_TOPICS = Object.freeze([
  Object.freeze({ id: 'economy', label: 'Economy', description: 'Own funds and ordinary production balance.' }),
  Object.freeze({ id: 'power', label: 'Power', description: 'Own electricity grid balance.' }),
  Object.freeze({ id: 'services', label: 'Services', description: 'Own ordinary service facilities and vehicles.' }),
  Object.freeze({ id: 'progress', label: 'Progress', description: 'What went well since the last check.' }),
  Object.freeze({ id: 'next-step', label: 'Next step', description: 'One practical resource or service step.' })
])

export const AIA_TOPIC_IDS = Object.freeze(AIA_TOPICS.map(topic => topic.id))

// Action kinds are deliberately narrow. `focus-*` links never carry an
// entity id or coordinate from the model: the client resolves them to a
// still-existing own ordinary infrastructure/service entity at click time.
export const AIA_ACTIONS = Object.freeze([
  Object.freeze({
    id: 'open-settings',
    label: 'Open own settings',
    kind: 'ui',
    description: 'Opens the game settings so the player can review their own configuration.'
  }),
  Object.freeze({
    id: 'focus-gas-station',
    label: 'Focus own Gas Station',
    kind: 'focus',
    targetType: 'gasStation',
    description: 'Centers the camera on an existing own Gas Station.'
  }),
  Object.freeze({
    id: 'focus-hospital',
    label: 'Focus own Hospital',
    kind: 'focus',
    targetType: 'hospital',
    description: 'Centers the camera on an existing own Hospital.'
  }),
  Object.freeze({
    id: 'focus-fire-department',
    label: 'Focus own Fire Department',
    kind: 'focus',
    targetType: 'fireDepartment',
    description: 'Centers the camera on an existing own Fire Department.'
  }),
  Object.freeze({
    id: 'focus-workshop',
    label: 'Focus own Vehicle Workshop',
    kind: 'focus',
    targetType: 'vehicleWorkshop',
    description: 'Centers the camera on an existing own Vehicle Workshop.'
  }),
  Object.freeze({
    id: 'focus-ai-center',
    label: 'Focus own AI Center',
    kind: 'focus',
    targetType: 'aiCenter',
    description: 'Centers the camera on the player’s own AI Center.'
  }),
  Object.freeze({
    id: 'focus-service-vehicle',
    label: 'Focus own service vehicles',
    kind: 'focus',
    targetType: 'serviceVehicle',
    description: 'Centers the camera on an own ordinary service/economy vehicle.'
  }),
  Object.freeze({
    id: 'queue-power-plant',
    label: 'Queue a Power Plant',
    kind: 'queue',
    buildingType: 'powerPlant',
    description: 'Queues one Power Plant through the normal production sidebar.'
  }),
  Object.freeze({
    id: 'queue-ore-refinery',
    label: 'Queue an Ore Refinery',
    kind: 'queue',
    buildingType: 'oreRefinery',
    description: 'Queues one Ore Refinery through the normal production sidebar.'
  }),
  Object.freeze({
    id: 'request-repair',
    label: 'Request workshop repair',
    kind: 'service',
    description: 'Sends own damaged ordinary service vehicles to an own Vehicle Workshop.'
  }),
  Object.freeze({
    id: 'request-refuel',
    label: 'Request refuel',
    kind: 'service',
    description: 'Sends own low-fuel ordinary service vehicles to an own Gas Station.'
  })
])

export const AIA_ACTION_IDS = Object.freeze(AIA_ACTIONS.map(action => action.id))

const topicById = new Map(AIA_TOPICS.map(topic => [topic.id, topic]))
const actionById = new Map(AIA_ACTIONS.map(action => [action.id, action]))

export function getAiaTopic(topicId) {
  return topicById.get(topicId) || null
}

export function getAiaAction(actionId) {
  return actionById.get(actionId) || null
}

export function isAiaTopicId(topicId) {
  return topicById.has(topicId)
}

export function isAiaActionId(actionId) {
  return actionById.has(actionId)
}

// Bounded validation of a raw model turn. Unknown topics/actions are
// silently dropped; only finite catalog ids survive, capped in count.
export const AIA_MAX_TOPICS_PER_TURN = 3
export const AIA_MAX_ACTIONS_PER_TURN = 3

export function sanitizeAiaModelTurn(raw) {
  if (!raw || typeof raw !== 'object') return null
  const topics = Array.isArray(raw.topics)
    ? [...new Set(raw.topics.filter(isAiaTopicId))].slice(0, AIA_MAX_TOPICS_PER_TURN)
    : []
  const actions = Array.isArray(raw.actions)
    ? [...new Set(raw.actions.filter(isAiaActionId))].slice(0, AIA_MAX_ACTIONS_PER_TURN)
    : []
  const emphasis = raw.emphasis === 'positive' || raw.emphasis === 'caution' ? raw.emphasis : 'neutral'
  return { topics, actions, emphasis }
}
