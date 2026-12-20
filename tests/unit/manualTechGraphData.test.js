import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { readManualProductionButtons, renderManualTechTree } from '../../scripts/manual-tech-tree.mjs'
import { buildManualTechGraph } from '../../scripts/manual-tech-graph-data.mjs'

const root = process.cwd()
const buttons = readManualProductionButtons(readFileSync(resolve(root, 'index.html'), 'utf8'),
  image => existsSync(resolve(root, 'public', image)))
const graph = buildManualTechGraph(buttons)
const node = id => graph.nodes.find(entry => entry.id === id)
const inbound = id => graph.edges.filter(edge => edge.to === id)

describe('Manual tech graph data', () => {
  it('[U07565] generates one canonical artwork node per production button', () => {
    const entities = graph.nodes.filter(entry => ['building', 'unit'].includes(entry.kind))
    expect(entities).toHaveLength(buttons.size)
    expect(entities.map(({ id }) => id).sort()).toEqual([...buttons.keys()].sort())
    for (const { id, image } of entities) expect(image).toBe(buttons.get(id).image)
    const page = renderManualTechTree(root)
    expect([...page.matchAll(/data-tech-(?:unit|building)="([^"]+)"/g)].map(match => match[1]).sort())
      .toEqual([...buttons.keys()].sort())
    expect(buildManualTechGraph(buttons)).toEqual(graph)
  })

  it('[U07566] ranks the valid forward edges while preserving the explicit rebuild branch', () => {
    expect(graph.nodes[0]).toMatchObject({ id: 'constructionYard', rank: 0 })
    expect(inbound('constructionYard')).toEqual([
      { from: 'vehicleWorkshop', to: 'constructionYard', kind: 'feedback', label: 'Rebuild only' }
    ])
    expect(inbound('street')).toEqual([])
    for (const { from, to, kind } of graph.edges) {
      expect(node(from)).toBeDefined()
      expect(node(to)).toBeDefined()
      if (kind !== 'feedback') expect(node(from).rank).toBeLessThan(node(to).rank)
    }
  })

  it('[U07567] preserves alternatives, concurrent requirements, counts and operational requirements', () => {
    const alternatives = graph.nodes.find(entry => entry.kind === 'gate' && entry.label === 'OR' &&
      inbound(entry.id).map(edge => edge.from).sort().join(',') === 'airstrip,helipad')
    expect(alternatives).toBeDefined()
    expect(node('planeFactory').description).toContain('Must be operational: (Helipad OR Airstrip)')
    expect(node('tank-v3').description).toContain('×2')
    const lab = inbound('technologyResearchCenter').find(edge => edge.label === 'Required to build')
    expect(node(lab.from)).toMatchObject({ kind: 'gate', label: 'AND' })
    expect(inbound(lab.from).map(edge => edge.from)).toEqual(expect.arrayContaining(['radarStation', 'commandCenter']))
  })

  it('[U07568] derives orbital and autonomy branches from research without duplicating buildings', () => {
    expect(inbound('tc.foundation')).toContainEqual({ from: 'technologyResearchCenter', to: 'tc.foundation', kind: 'normal', label: 'Research' })
    for (const [perk, id] of [
      ['tc.autonomy', 'droneFactory'],
      ['tc.autonomy', 'aiCenter'],
      ['tc.orbit', 'rocketLaunchBase'],
      ['tc.orbit', 'spaceshipFactory']
    ]) {
      const build = inbound(id).find(edge => edge.label === 'Required to build')
      expect(inbound(build.from).some(edge => edge.from === perk)).toBe(true)
      expect(node(id).description).toContain(node(perk).label)
      expect(node(id).rank).toBeGreaterThan(node(perk).rank)
    }
  })
})
