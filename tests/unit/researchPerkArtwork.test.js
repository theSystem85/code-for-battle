import { expect, it } from 'vitest'
import { RESEARCH_PERKS } from '../../src/perks/researchCatalog.js'

it('[U09991] assigns each orbital child a distinct matching sidebar badge without changing dependency depth', () => {
  const children = RESEARCH_PERKS.filter(perk => perk.requires.all.includes('tc.orbit'))
  expect(children.map(child => child.badge)).toEqual(children.map(child => `images/sidebar/${child.blueprints[0].image}.webp`))
  expect(new Set(children.map(child => child.badge)).size).toBe(4)
  expect(RESEARCH_PERKS.filter(perk => perk.requires.all.includes('tc.foundation')).map(perk => perk.id)).toEqual(['tc.autonomy', 'tc.orbit'])
})
