import { aircraftProductionSites } from '../src/production/aircraftProductionRules.js'
import { buildingPrerequisites, describeBuildingRequirements } from '../src/production/buildingPrerequisites.js'
import { productionUnlockRules, VEHICLE_FACTORY_UNIT_TYPES } from '../src/production/productionUnlockRules.js'
import { RESEARCH_PERKS } from '../src/perks/researchCatalog.js'

export function buildManualTechGraph(buttons) {
  const nodes = new Map([...buttons].map(([id, entry]) => [id, { ...entry }]))
  const edges = new Map()
  const grouped = new Map()
  const label = id => {
    if (!nodes.has(id)) throw new Error('Unknown Manual Tech Tree edge: ' + id)
    return nodes.get(id).label
  }
  function edge(from, to, kind = 'normal', note = '') {
    label(from)
    label(to)
    const key = JSON.stringify([from, to, kind])
    const old = edges.get(key)
    if (old) {
      if (note && !old.label.split('; ').includes(note)) old.label = [old.label, note].filter(Boolean).join('; ')
    } else edges.set(key, { from, to, kind, label: note })
  }

  // Share equivalent expressions, but keep distinct operational/count contexts.
  function gate(values, operator, note = '') {
    const ids = [...new Set(values)]
    const key = JSON.stringify([operator, [...ids].sort(), note])
    if (ids.length === 1 && !note) return ids[0]
    if (grouped.has(key)) return grouped.get(key)
    const id = 'tech-gate-' + (grouped.size + 1)
    if (nodes.has(id)) throw new Error('Production ID conflicts with gate: ' + id)
    grouped.set(key, id)
    nodes.set(id, { id, kind: 'gate', label: operator, description: [ids.map(label).join(' ' + operator + ' '), note].filter(Boolean).join(' · ') })
    for (const from of ids) edge(from, id, operator === 'OR' ? 'alternative' : 'normal', note)
    return id
  }
  const group = value => Array.isArray(value) ? gate(value, 'OR') : value
  const phrase = value => Array.isArray(value) ? '(' + value.map(label).join(' OR ') + ')' : label(value)
  const ruleLabel = rule => rule.requires.map(phrase).join(' AND ') +
    (rule.count > 1 ? ' (×' + rule.count + ')' : '') + (rule.operational ? ' (operational)' : '')
  const ruleInput = rule => {
    const args = rule.requires.map(group)
    return args.length > 1 ? gate(args, 'AND', rule.operational ? 'Operational' : '') : args[0]
  }
  function ruleEdges(rules, id, type) {
    if (!rules.length) return ''
    if (rules.length > 1) {
      const combine = gate(rules.map(ruleInput), 'OR', rules.map(ruleLabel).join(' OR '))
      edge(combine, id, 'alternative', type)
    } else {
      edge(ruleInput(rules[0]), id, 'normal', type + ': ' + ruleLabel(rules[0]))
    }
    return type + ': ' + rules.map(ruleLabel).join(' OR ') + '.'
  }

  for (const perk of RESEARCH_PERKS) {
    if (nodes.has(perk.id)) throw new Error('Production ID conflicts with research: ' + perk.id)
    nodes.set(perk.id, { id: perk.id, kind: 'research', label: perk.name, description: perk.summary })
  }
  for (const perk of RESEARCH_PERKS) {
    const from = perk.requires.all.length ? gate(perk.requires.all, 'AND') : 'technologyResearchCenter'
    edge(from, perk.id, 'normal', 'Research')
  }

  for (const { id, kind } of buttons.values()) {
    const node = nodes.get(id)
    const rules = productionUnlockRules.filter(rule => rule[kind === 'building' ? 'buildings' : 'units']?.includes(id))
    if (kind === 'building') {
      if (id === 'constructionYard') {
        node.description = 'Starting structure. A Vehicle Workshop is required only to rebuild it.'
        for (const { type } of describeBuildingRequirements(id)) edge(group(type), id, 'feedback', 'Rebuild only')
        continue
      }
      // FEAT-36d89a5c21d244fe85edf2ac2c19b292 / FEAT-c95624c1df0b4e4191cb9a3ac31edec0:
      // requireAll entries (civilian orbital payload prerequisites) are AND
      // gates with operational semantics, unlike the OR alternative groups.
      const requirementEntries = describeBuildingRequirements(id)
      const andOperationalKeys = new Set(requirementEntries.filter(entry => entry.requireAll).map(entry => JSON.stringify(entry.type)))
      const requirements = new Map(requirementEntries.map(({ type }) => [JSON.stringify(type), type]))
      const { researchPerk, operationalPrerequisite } = buildingPrerequisites[id] || {}
      if (researchPerk) requirements.set(JSON.stringify(researchPerk), researchPerk)
      const values = [...requirements.values()]
      const groupValue = value => andOperationalKeys.has(JSON.stringify(value)) ? gate(value, 'AND', 'Operational') : group(value)
      const phraseValue = value => andOperationalKeys.has(JSON.stringify(value))
        ? '(' + value.map(label).join(' AND ') + ')'
        : phrase(value)
      if (values.length) {
        const input = values.map(groupValue)
        edge(gate(input, 'AND'), id, 'normal', 'Required to build')
      }
      const direct = new Set(values.filter(value => !Array.isArray(value)))
      const extraRules = rules.filter(rule => rule.operational || rule.count > 1 || !rule.requires.every(value => direct.has(value)))
      const sidebar = ruleEdges(extraRules, id, 'Sidebar unlock')
      node.description = [values.length ? 'Required to build: ' + values.map(phraseValue).join(' AND ') + '.' : 'Available at the start without technology prerequisites.',
        operationalPrerequisite ? 'Must be operational: ' + phrase(operationalPrerequisite) + '.' : '', sidebar].filter(Boolean).join(' ')
    } else {
      if (!rules.length) throw new Error('Missing unit unlock rule: ' + id)
      const unlock = ruleEdges(rules, id, 'Sidebar unlock')
      const bases = aircraftProductionSites[id]
      const vehicle = VEHICLE_FACTORY_UNIT_TYPES.includes(id)
      const sites = bases || (vehicle ? ['vehicleFactory'] : [])
      if (sites.length && !rules.every(rule => sites.some(site => rule.requires.includes(site)))) {
        edge(sites.length > 1 ? gate(sites, 'OR', 'Operational producer') : sites[0], id, 'normal', 'Operational producer')
      }
      node.description = [unlock, sites.length ? 'Operational producer: ' + sites.map(label).join(' OR ') + '.' : ''].filter(Boolean).join(' ')
    }
  }

  const dependencies = new Map([...nodes.keys()].map(id => [id, []]))
  for (const { from, to, kind } of edges.values()) {
    if (kind !== 'feedback') dependencies.get(to).push(from)
  }
  const open = new Set()
  function rank(id) {
    const node = nodes.get(id)
    if (node.rank !== undefined) return node.rank
    if (open.has(id)) throw new Error('Unexpected non-rebuild Tech Tree cycle at ' + id)
    open.add(id)
    node.rank = id === 'constructionYard' ? 0 : Math.max(0, ...dependencies.get(id).map(rank)) + 1
    open.delete(id)
    return node.rank
  }
  for (const id of nodes.keys()) rank(id)
  return { nodes: [...nodes.values()].sort((a, b) => a.rank - b.rank), edges: [...edges.values()] }
}
