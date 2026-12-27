import { normalize, variants } from './englishCommands.js'

const ordinary = [
  ['building', 'powerPlant', 'power plants'], ['building', 'oreRefinery', 'ore refineries'],
  ['building', 'hospital', 'hospitals'], ['building', 'gasStation', 'gas stations'],
  ['building', 'fireDepartment', 'fire departments'], ['building', 'street', 'streets'],
  ['unit', 'harvester', 'harvesters'], ['unit', 'ambulance', 'ambulances'],
  ['unit', 'fireEngine', 'fire engines'], ['unit', 'tankerTruck', 'tanker trucks'],
  ['unit', 'rescueHelicopter', 'rescue helicopters'], ['unit', 'supplyShip', 'supply ships']
]
export const commands = [
  { id: 'pause', label: 'Pause game', patterns: 'pause game' },
  { id: 'resume', label: 'Resume game', patterns: 'resume game' },
  { id: 'focus', label: 'Focus latest own notification', patterns: 'focus; focus last notification' },
  { id: 'research', label: 'Open research', patterns: 'open research; show research' },
  { id: 'map', label: 'Open map settings', patterns: 'open map settings; show map settings' },
  ...Array.from({ length: 9 }, (_, i) => ({ id: 'group-' + (i + 1), label: 'Select group ' + (i + 1), patterns: 'select group ' + (i + 1) })),
  ...ordinary.flatMap(([kind, type, plural]) => [
    { id: 'build-' + type, label: 'Build ' + plural, patterns: 'build {number} ' + plural, kind, type, plural },
    { id: 'clear-' + type, label: 'Clear ' + plural, patterns: 'clear ' + plural + '; clear ' + (plural.endsWith('ies') ? plural.slice(0, -3) + 'y' : plural.replace(/s$/, '')) + '; build no more ' + plural, kind, type, plural }
  ])
]
export const defaults = () => Object.fromEntries(commands.map(command => [command.id, command.patterns]))
export function compileMappings(mappings) {
  const index = new Map()
  const errors = []
  for (const command of commands) {
    for (const phrase of (mappings[command.id] || '').split(';').map(s => s.trim()).filter(Boolean)) {
      if (/\{(?!number\})|\}(?!$)/.test(phrase.replaceAll('{number}', ''))) {
        errors.push(command.label + ': invalid placeholder')
        continue
      }
      if (phrase.includes('{number}') && (!command.id.startsWith('build-') || phrase.split('{number}').length !== 2)) {
        errors.push(command.label + ': quantity only allowed once in Build patterns')
        continue
      }
      for (const variant of variants(phrase, command.plural)) {
        if (!variant.text) continue
        const prior = index.get(variant.text)
        if (prior && (prior.command.id !== command.id || prior.quantity !== variant.quantity)) errors.push('Duplicate: ' + variant.text)
        else index.set(variant.text, { command, quantity: variant.quantity })
      }
    }
  }
  return { errors: [...new Set(errors)], match: text => index.get(normalize(text)) || null }
}
