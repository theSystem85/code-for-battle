import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { buildingData } from '../../src/data/buildingData.js'
import { RESEARCH_PERK_CATALOG } from '../../src/perks/researchCatalog.js'

describe('Orbital display names', () => {
  it('[U14980] uses consistent ordinary labels in the sidebar, registry and research blueprints without changing persisted IDs', () => {
    const names = {
      civilianSolarArray: 'Icarus Solar Satellite',
      civilianComputeStation: 'Orbital Compute Station',
      civilianEarthObservation: 'Reconnaissance Satellite',
      civilianBroadbandRelay: 'Orbital Broadband Relay',
      civilianReceiverStation: 'Receiver Station'
    }
    const html = readFileSync('index.html', 'utf8')
    const blueprints = RESEARCH_PERK_CATALOG.flatMap(perk => perk.blueprints)
    for (const [type, name] of Object.entries(names)) {
      expect(buildingData[type].displayName).toBe(name)
      expect(blueprints.find(blueprint => blueprint.type === type)?.name).toBe(name)
      expect(html).toContain(`alt="${name}"`)
      expect(html).toContain(`<span class="building-name">${name}</span>`)
    }
  })
})
