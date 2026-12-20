import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { buildManualTechGraph } from './manual-tech-graph-data.mjs'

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
  const graph = buildManualTechGraph(buttons)
  const nodes = graph.nodes.map(node => {
    const entity = node.kind === 'building' || node.kind === 'unit'
    const artwork = node.image ? '<img src="/' + text(node.image) + '" alt="" width="32" height="32" loading="lazy">' : ''
    return '<button type="button" class="tech-graph__node tech-graph__node--' + node.kind + '" id="tech-item-' + text(node.id) +
      '" data-node-id="' + text(node.id) + '"' + (entity ? ' data-tech-' + node.kind + '="' + text(node.id) + '"' : '') +
      ' title="' + text(node.description || '') + '">' + artwork + '<span>' + text(node.label) + '</span></button>'
  }).join('\n')
  // An escaped less-than prevents parser termination even if a future label
  // includes a literal closing script tag.
  const data = JSON.stringify(graph).replaceAll('<', '\\u003c')
  return '<div class="tech-graph__viewport"><div class="tech-graph__canvas">' +
    '<svg class="tech-graph__edges" aria-hidden="true"></svg>' + nodes + '</div></div>' +
    '<script type="application/json" id="tech-graph-data">' + data + '</script>'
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
