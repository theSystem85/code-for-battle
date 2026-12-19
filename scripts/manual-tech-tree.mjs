import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { aircraftProductionSites } from '../src/production/aircraftProductionRules.js'
import { buildingPrerequisites, describeBuildingRequirements } from '../src/production/buildingPrerequisites.js'
import { productionUnlockRules, VEHICLE_FACTORY_UNIT_TYPES } from '../src/production/productionUnlockRules.js'
import { RESEARCH_PERKS } from '../src/perks/researchCatalog.js'

const manualPath = 'docs/user-documentation.html'
const slot = '<!-- GENERATED_PRODUCTION_TECH_TREE -->'
const text = value => String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const keyPattern = /^[a-zA-Z0-9._-]+$/

export function readManualProductionButtons(index, assetExists) {
  const buttons = new Map()
  for (const match of index.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)) {
    const [, attrs, content] = match
    const type = attrs.match(/\bdata-(unit|building)-type="([^"]+)"/)
    if (!type || !/\bproduction-button\b/.test(attrs)) continue
    const [, kind, id] = type
    const image = content.match(/<img\b[^>]*\bdata-src="([^"]+)"/)?.[1]
    const label = content.match(new RegExp('<span class="' + kind + '-name">([^<]+)</span>'))?.[1]
    if (!keyPattern.test(id) || buttons.has(id) || !label || !/^images\/sidebar\/[\w.-]+\.webp$/.test(image || '') || !assetExists(image)) {
      throw new Error('Invalid production button metadata for ' + id)
    }
    buttons.set(id, { kind, id, label, image })
  }
  if (![...buttons.values()].some(entry => entry.kind === 'building') ||
      ![...buttons.values()].some(entry => entry.kind === 'unit')) throw new Error('No production buttons for Manual Tech Tree')
  return buttons
}

function productionTechGraph(buttons) {
  const research = new Map(RESEARCH_PERKS.map(perk => [perk.id, perk]))
  const node = (id, link = false) => {
    const entry = buttons.get(id)
    if (!entry) {
      const perk = research.get(id)
      if (!perk) throw new Error('Unknown Manual Tech Tree edge: ' + id)
      return '<span class="tech-node tech-node--building">' + text(perk.name) + ' research</span>'
    }
    const start = link ? '<a href="#tech-item-' + id + '"' : '<span'
    return start + ' class="tech-node tech-node--' + entry.kind + '"><img src="/' + text(entry.image) +
      '" alt="" width="22" height="22" loading="lazy">' + text(entry.label) + (link ? '</a>' : '</span>')
  }
  const joins = (values, operator) => values.join('<span class="tech-arrow">' + operator + '</span>')
  const group = values => Array.isArray(values) ? '<span class="tech-or">' + joins(values.map(id => node(id, true)), 'OR') + '</span>' : node(values, true)
  const rulesFor = (id, kind) => productionUnlockRules.filter(rule => rule[kind]?.includes(id))
  const joinsRules = rules => joins(rules.map(rule => '<span class="tech-or">' +
    joins(rule.requires.map(group), 'AND') + (rule.count > 1 ? ' × ' + rule.count : '') +
    (rule.operational ? ' <small>(operational)</small>' : '') + '</span>'), 'OR')
  const rows = kind => [...buttons.values()].filter(entry => entry.kind === kind).map(({ id }) => {
    let edge
    if (kind === 'building') {
      const metadata = buildingPrerequisites[id] || {}
      const prerequisites = [...new Set(describeBuildingRequirements(id).map(requirement => group(requirement.type)))]
      if (metadata.researchPerk) prerequisites.push(group(metadata.researchPerk))
      const unlocks = rulesFor(id, 'buildings')
      edge = (prerequisites.length ? joins(prerequisites, 'AND') : '<span>No tech prerequisite</span>') +
        (unlocks.length ? '<small class="tech-edge-note">Sidebar unlock: ' + joinsRules(unlocks) + '</small>' : '')
    } else {
      const rules = rulesFor(id, 'units')
      if (!rules.length) throw new Error('Missing unit unlock rule: ' + id)
      edge = joinsRules(rules)
      if (aircraftProductionSites[id]) edge += '<small class="tech-edge-note">Operational producer: ' + group(aircraftProductionSites[id]) + '</small>'
      else if (VEHICLE_FACTORY_UNIT_TYPES.includes(id) && rules.some(rule => !rule.requires.includes('vehicleFactory'))) {
        edge += '<small class="tech-edge-note">Also requires ' + node('vehicleFactory', true) + ' for production.</small>'
      }
    }
    return '<div class="tech-row" id="tech-item-' + id + '" data-tech-' + kind + '="' + id + '"><div class="tech-prerequisites">' + edge +
      '</div><span class="tech-arrow" aria-label="unlocks">→</span>' + node(id) + '</div>'
  }).join('\n')
  for (const rule of productionUnlockRules) {
    for (const id of [...(rule.units || []), ...(rule.buildings || [])]) node(id)
    for (const requirement of rule.requires) group(requirement)
  }
  return '<h3>Building branches</h3><div class="tech-tree">' + rows('building') + '</div>' +
    '<h3>Unit branches</h3><div class="tech-tree">' + rows('unit') + '</div>'
}

export function renderManualTechTree(root) {
  const template = readFileSync(resolve(root, 'public', manualPath), 'utf8')
  if (template.split(slot).length !== 2) throw new Error('Manual must contain exactly one Tech Tree generation slot')
  const buttons = readManualProductionButtons(readFileSync(resolve(root, 'index.html'), 'utf8'),
    image => existsSync(resolve(root, 'public', image)))
  return template.replace(slot, () => productionTechGraph(buttons))
}

export function manualTechTreePlugin() {
  let config
  return {
    name: 'manual-production-tech-tree',
    configResolved(value) { config = value },
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        if (request.url?.split('?')[0] !== '/' + manualPath) return next()
        try {
          const manual = renderManualTechTree(config.root)
          response.setHeader('Content-Type', 'text/html; charset=utf-8')
          response.end(manual)
        } catch (error) {
          next(error)
        }
      })
    },
    buildStart() {
      if (config.command === 'build') renderManualTechTree(config.root)
    },
    writeBundle() {
      writeFileSync(resolve(config.root, config.build.outDir, manualPath), renderManualTechTree(config.root))
    }
  }
}
