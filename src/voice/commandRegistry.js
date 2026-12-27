import { normalize, variants } from './englishCommands.js'

const ordinary = [
  ['building', 'powerPlant', 'power plants'], ['building', 'oreRefinery', 'ore refineries'],
  ['building', 'hospital', 'hospitals'], ['building', 'gasStation', 'gas stations'],
  ['building', 'fireDepartment', 'fire departments'], ['building', 'street', 'streets'],
  ['unit', 'harvester', 'harvesters'], ['unit', 'ambulance', 'ambulances'],
  ['unit', 'fireEngine', 'fire engines'], ['unit', 'tankerTruck', 'tanker trucks'],
  ['unit', 'rescueHelicopter', 'rescue helicopters'], ['unit', 'supplyShip', 'supply ships']
]
const selectableTypes = [
  ['tank', 'tank v1', 'tanks v1'],
  ['lightTank', 'light tank', 'light tanks'],
  ['tank-v2', 'tank v2', 'tanks v2'],
  ['tank-v3', 'tank v3', 'tanks v3'],
  ['rocketTank', 'rocket tank', 'rocket tanks'],
  ['rescueHelicopter', 'rescue helicopter', 'rescue helicopters'],
  ['scoutQuadcopter', 'recon quadcopter', 'recon quadcopters'],
  ['supplyQuadcopter', 'supply quadcopter', 'supply quadcopters'],
  ['strikeQuadcopter', 'strike quadcopter', 'strike quadcopters'],
  ['apache', 'apache', 'apaches'],
  ['f22Raptor', 'f22 raptor', 'f22 raptors'],
  ['c5Galaxy', 'c 5 galaxy', 'c 5 galaxies'],
  ['f35', 'f35', 'f35s'],
  ['howitzer', 'howitzer', 'howitzers'],
  ['recoveryTank', 'recovery tank', 'recovery tanks'],
  ['harvester', 'harvester', 'harvesters'],
  ['ambulance', 'ambulance', 'ambulances'],
  ['fireEngine', 'fire engine', 'fire engines'],
  ['flareTank', 'zippo flame tank', 'zippo flame tanks'],
  ['tankerTruck', 'tanker truck', 'tanker trucks'],
  ['ammunitionTruck', 'ammunition truck', 'ammunition trucks'],
  ['mineLayer', 'mine layer', 'mine layers'],
  ['destroyer', 'destroyer', 'destroyers'],
  ['supplyShip', 'supply ship', 'supply ships'],
  ['hovercraft', 'hovercraft', 'hovercraft'],
  ['vehicleFerry', 'vehicle ferry', 'vehicle ferries'],
  ['aircraftCarrier', 'aircraft carrier', 'aircraft carriers'],
  ['navalMineLayer', 'naval mine layer', 'naval mine layers'],
  ['battleship', 'battleship', 'battleships'],
  ['submarine', 'submarine', 'submarines'],
  ['mineSweeper', 'mine sweeper', 'mine sweepers']
]
export const commands = [
  ...selectableTypes.flatMap(([type, singular, plural]) => [
    { id: 'select-one-' + type, label: 'Select one visible ' + singular, patterns: 'select one ' + singular + '; select ' + singular, selectionType: type, allVisible: false },
    { id: 'select-all-' + type, label: 'Select all visible ' + plural, patterns: 'select all ' + plural + (plural === singular ? '' : '; select ' + plural), selectionType: type, allVisible: true }
  ]),
  { id: 'save', label: 'Save game', patterns: 'save game; save the game' },
  { id: 'open-cheats', label: 'Open cheat console (local play)', patterns: 'open cheat menu; open cheat console' },
  ...[1000, 5000, 10000].map(amount => ({ id: 'cheat-give-' + amount, label: 'Enter local game money cheat ' + amount, patterns: 'cheat give ' + amount + '; cheat give ' + (amount / 1000) + ' thousand', cheatCode: 'give ' + amount })),
  { id: 'return-workshop', label: 'Return ordinary vehicles to workshop', patterns: 'return to workshop; return to vehicle workshop' },
  { id: 'return-gas', label: 'Return ordinary vehicles to gas station', patterns: 'return to gas station; return for refuel' },
  { id: 'return-hospital', label: 'Return ambulances to hospital', patterns: 'return to hospital; refill ambulance' },
  { id: 'request-fuel', label: 'Request ordinary vehicle fuel', patterns: 'request refuel; request fuel' },
  { id: 'request-repair', label: 'Request ordinary vehicle repair', patterns: 'request repair; request maintenance' },
  { id: 'request-crew', label: 'Request ordinary vehicle crew', patterns: 'request healing; request crew' },
  { id: 'cancel-workshop-service', label: 'Cancel selected workshop service', patterns: 'stop workshop service; cancel workshop service' },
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
