import {
  isLocalOrdinaryBlueprintReservationMode, ownsOrdinaryBlueprintReservation,
  ORDINARY_BLUEPRINT_BLOCK_TIMEOUT_MS, ORDINARY_CIVILIAN_BUILDING_TYPES
} from '../../planning/ordinaryBlueprintReservation.js'
import { ORDINARY_BLUEPRINT_POLICY_VERSION } from '../../planning/ordinaryBlueprintPolicy.js'

// Descriptions only. Never invoke placement, queue or retry to infer a state.
export function reservationSnapshot(state) {
  if (state.multiplayerSession?.localRole !== 'host' || !isLocalOrdinaryBlueprintReservationMode(state) ||
      !/^player[1-4]$/.test(state.humanPlayer) || !Array.isArray(state.blueprints)) return null
  let total = 0
  let timedOut = 0
  for (const plan of state.blueprints) {
    if (!ownsOrdinaryBlueprintReservation(plan, state.humanPlayer)) continue
    total++
    if (plan.reservation.timedOut === true) timedOut++
  }
  return { total, timedOut }
}

const limit = ORDINARY_BLUEPRINT_BLOCK_TIMEOUT_MS.toLocaleString('en-US') + ' sim ms'
// Each directed edge has a source, condition, destination and optional child view.
export const workflows = {
  construction: {
    title: 'Civilian construction',
    children: ['creation', 'blockage', 'save', 'production']
  },
  creation: {
    title: 'Reservation creation', routine: 'createOrdinaryBlueprintReservation',
    note: 'Allowed civilian types · ' + ORDINARY_CIVILIAN_BUILDING_TYPES.join(', '),
    edges: [
      ['Eligibility', 'Outside allowlist', 'Rejected'],
      ['Eligibility', 'Civilian type', 'Coordinates'],
      ['Coordinates', 'Negative or unsafe integer input, including fractions', 'Rejected'],
      ['Coordinates', 'Both safe integers ≥ 0', 'Footprint', 'footprint'],
      ['Footprint', 'Overlap or placement denied', 'Rejected'],
      ['Footprint', 'Clear and placement approved', 'Reserved']
    ],
    children: ['footprint']
  },
  footprint: {
    title: 'Footprint', routine: 'overlapsBlueprintFootprint',
    note: 'The placement callback is an external input. Its internal rules are unmapped.',
    edges: [
      ['Compare plans', 'Rectangles intersect', 'Overlap'],
      ['Compare plans', 'No intersection', 'Placement check'],
      ['Placement check', 'Callback approves', 'Clear'],
      ['Placement check', 'Callback denies', 'Denied']
    ]
  },
  blockage: {
    title: 'Blocked reservation', routine: 'evaluateOrdinaryBlueprintReservation',
    note: 'Read from top to bottom. Continuous blockage uses the paused, speed-scaled simulation clock.',
    edges: [
      ['Evaluate', 'Unrecognized policy', 'Not reserved'],
      ['Evaluate', 'Recognized reservation', 'Timeout check'],
      ['Timeout check', 'Already timed out', 'Timed out', 'retry'],
      ['Timeout check', 'No prior timeout', 'Placement'],
      ['Placement', 'Can place now', 'Ready'],
      ['Placement', 'Cannot place', 'Blocked time'],
      ['Blocked time', 'Below ' + limit, 'Waiting'],
      ['Blocked time', 'At least ' + limit, 'Timed out', 'retry']
    ],
    children: ['retry']
  },
  retry: {
    title: 'Explicit retry', routine: 'retryOrdinaryBlueprintReservation',
    note: 'Clearing an obstruction alone cannot release a timeout. Retry does not guarantee placement.',
    edges: [
      ['Timed out', 'No retry, even if clear', 'Held'],
      ['Timed out', 'Explicit retry', 'Timer reset'],
      ['Timer reset', 'Next evaluation', 'Recheck placement']
    ]
  },
  save: {
    title: 'Save metadata', routine: 'serializeOrdinaryBlueprint',
    note: 'A valid owner is preserved. No owner identifiers are shown.',
    edges: [
      ['Blueprint', 'Legacy plan', 'Base fields'],
      ['Blueprint', 'Recognized reservation', 'Policy v' + ORDINARY_BLUEPRINT_POLICY_VERSION],
      ['Policy v' + ORDINARY_BLUEPRINT_POLICY_VERSION, 'Valid nonnegative blockedSince or null', 'Timer and timeout flag']
    ]
  },
  production: { title: 'Production lifecycle', gap: 'Queue admission, completion and cancellation are outside the reservation evaluator.' },
  economy: { title: 'Economy and resources', gap: 'Resource gathering and delivery transitions have no verified mapping here.' },
  services: { title: 'Noncombat services', gap: 'Service selection and completion have no verified mapping here.' },
  receipts: { title: 'Pilot receipts', gap: 'No receipt adapter. Queue admission alone cannot establish completion.' }
}
