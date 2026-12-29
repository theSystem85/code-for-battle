// Local commentary composer for AIA.
//
// Canonical TODO: FEAT-13b637dcecd34cd18c1e5dcdd363d411 (see specs/aia-player-assistant.md).
//
// Every displayed sentence is composed here from verified local facts in the
// sanitized context snapshot. The model's sanitized turn only selects which
// finite topics/suggestions to surface and the emphasis tone; model free text
// is never rendered and never executed.

import { getAiaAction } from './aiaCatalog.js'

function formatMoney(amount) {
  return `$${Math.max(0, Math.floor(amount)).toLocaleString('en-US')}`
}

function formatMw(value) {
  return `${Math.round(value)} MW`
}

function plural(count, singular, pluralName) {
  return `${count} ${count === 1 ? singular : (pluralName || `${singular}s`)}`
}

function economySentence(context) {
  const { money, buildings, units } = context
  const parts = [`Bank: ${formatMoney(money)}.`]
  const infrastructure = []
  if (buildings.powerPlant > 0) infrastructure.push(plural(buildings.powerPlant, 'Power Plant'))
  if (buildings.oreRefinery > 0) infrastructure.push(plural(buildings.oreRefinery, 'Ore Refinery'))
  if (infrastructure.length > 0) parts.push(`Running: ${infrastructure.join(', ')}.`)
  if (buildings.oreRefinery === 0) {
    parts.push('Without an Ore Refinery, harvested ore cannot be sold yet.')
  } else if ((units.harvester || 0) === 0) {
    parts.push('No Harvester is mining, so the refinery has nothing to process.')
  } else {
    parts.push(`Income flow is active with ${plural(units.harvester, 'Harvester')}.`)
  }
  return parts.join(' ')
}

function powerSentence(context) {
  const { net, production, consumption, lowEnergy } = context.power
  if (lowEnergy || net < 0) {
    return `Power grid is strained: ${formatMw(production)} produced against ${formatMw(consumption)} consumed (deficit ${formatMw(Math.abs(net))}). Production is slowed until the grid recovers.`
  }
  return `Power grid is stable: ${formatMw(production)} produced, ${formatMw(consumption)} consumed.`
}

function servicesSentence(context) {
  const { buildings, service } = context
  const facilities = []
  if (buildings.gasStation > 0) facilities.push(plural(buildings.gasStation, 'Gas Station'))
  if (buildings.hospital > 0) facilities.push(plural(buildings.hospital, 'Hospital'))
  if (buildings.fireDepartment > 0) facilities.push(plural(buildings.fireDepartment, 'Fire Department'))
  if (buildings.vehicleWorkshop > 0) facilities.push(plural(buildings.vehicleWorkshop, 'Vehicle Workshop'))
  const parts = []
  if (facilities.length > 0) parts.push(`Ordinary services: ${facilities.join(', ')}.`)
  else parts.push('No ordinary service facilities are running yet.')
  if (service.damagedVehicles > 0) parts.push(`${plural(service.damagedVehicles, 'service vehicle')} need repair.`)
  if (service.lowFuelVehicles > 0) parts.push(`${plural(service.lowFuelVehicles, 'service vehicle')} run low on fuel.`)
  return parts.join(' ')
}

function progressSentence(progress) {
  if (!progress) return 'No progress snapshot is available yet.'
  const items = []
  for (const entry of progress.buildings || []) {
    items.push(`+${entry.delta} ${entry.type === 'powerPlant' ? 'Power Plant' : entry.type === 'oreRefinery' ? 'Ore Refinery' : entry.type === 'aiCenter' ? 'AI Center' : entry.type.replace(/([A-Z])/g, ' $1').replace(/^./, c => c.toUpperCase()).trim()}`)
  }
  for (const entry of progress.units || []) {
    items.push(`+${entry.delta} ${entry.type === 'harvester' ? 'Harvester' : entry.type === 'tankerTruck' ? 'Tanker Truck' : entry.type === 'recoveryTank' ? 'Recovery Tank' : entry.type === 'fireEngine' ? 'Fire Engine' : 'Ambulance'}`)
  }
  if (Number.isFinite(progress.moneyDelta) && progress.moneyDelta !== 0) {
    items.push(`funds ${progress.moneyDelta > 0 ? '+' : '−'}${formatMoney(Math.abs(progress.moneyDelta))}`)
  }
  if (items.length === 0) return 'No new completions since the last check.'
  return `Since last check: ${items.join(', ')}.`
}

function nextStepSentence(context) {
  const { power, buildings, units, service, queue } = context
  if (power.net < 0) return 'Next practical step: queue a Power Plant to clear the grid deficit.'
  if (buildings.oreRefinery === 0) return 'Next practical step: queue an Ore Refinery so harvesters can deliver ore.'
  if ((units.harvester || 0) === 0 && buildings.oreRefinery > 0) return 'Next practical step: produce a Harvester from your Vehicle Factory to start earning.'
  if (buildings.powerPlant === 0) return 'Next practical step: queue a Power Plant to keep the grid healthy.'
  if (queue.readyToPlace > 0) return 'Next practical step: place your ready buildings from the production sidebar.'
  if (service.damagedVehicles > 0 && buildings.vehicleWorkshop > 0) return 'Next practical step: send damaged service vehicles to the Vehicle Workshop for repair.'
  if (service.lowFuelVehicles > 0 && buildings.gasStation > 0) return 'Next practical step: refuel low service vehicles at your Gas Station.'
  return 'Next practical step: keep the balance — enough Harvesters for your refineries and spare grid capacity.'
}

const TOPIC_SENTENCES = {
  economy: economySentence,
  power: powerSentence,
  services: servicesSentence,
  progress: progress => progressSentence(progress),
  'next-step': context => nextStepSentence(context)
}

function emphasisLead(emphasis) {
  if (emphasis === 'positive') return 'Things are looking good. '
  if (emphasis === 'caution') return 'A few things need attention. '
  return ''
}

function fallbackSuggestions(context) {
  const suggestions = []
  const { power, buildings, service } = context
  if (power.net < 0 || buildings.powerPlant === 0) suggestions.push('queue-power-plant')
  if (buildings.oreRefinery === 0) suggestions.push('queue-ore-refinery')
  if (service.damagedVehicles > 0 && buildings.vehicleWorkshop > 0) suggestions.push('request-repair')
  if (service.lowFuelVehicles > 0 && buildings.gasStation > 0) suggestions.push('request-refuel')
  return suggestions.slice(0, 3)
}

/**
 * Compose the AIA commentary entry entirely from verified local facts.
 *
 * @param {object} context sanitized aggregate context (buildAiaContext)
 * @param {{ topics?: string[], actions?: string[], emphasis?: string }|null} turn sanitized model turn or null
 * @param {object|null} progress benign progress diff (diffAiaContexts)
 * @returns {{ text: string, suggestions: Array<{ id: string, label: string }> }}
 */
export function composeAiaCommentary(context, turn, progress) {
  if (!context || typeof context !== 'object') {
    return { text: 'AIA has no economy snapshot yet.', suggestions: [] }
  }
  const topics = Array.isArray(turn?.topics) && turn.topics.length > 0
    ? turn.topics
    : ['economy', 'power', 'services', 'progress', 'next-step']
  const sentences = []
  for (const topicId of topics) {
    const builder = TOPIC_SENTENCES[topicId]
    if (!builder) continue
    const sentence = topicId === 'progress' ? builder(progress) : builder(context)
    if (sentence) sentences.push(sentence)
  }
  const text = emphasisLead(turn?.emphasis) + sentences.join(' ')

  const actionIds = Array.isArray(turn?.actions) && turn.actions.length > 0
    ? turn.actions
    : fallbackSuggestions(context)
  const suggestions = actionIds
    .map(id => getAiaAction(id))
    .filter(Boolean)
    .slice(0, 3)
    .map(action => ({ id: action.id, label: action.label }))
  return { text, suggestions }
}
