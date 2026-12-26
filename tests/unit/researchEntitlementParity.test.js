import { beforeEach, describe, expect, it } from 'vitest'
import { gameState } from '../../src/gameState.js'
import { applyPerkPurchase, canPurchasePerk, getPerkLedger, grantPerkStars, resetPerkState } from '../../src/perks/perkState.js'
import { getAdvancedBuildingRequirement } from '../../src/production/advancedBuildingAccess.js'
import { hasOperationalBuilding, hasResearchCenterPrerequisites } from '../../src/production/researchCenterRequirements.js'
import { computeAvailableBuildingTypes } from '../../src/ai-api/techTree.js'
import { nextOrdinaryResearchInfrastructure } from '../../src/production/ordinaryResearchInfrastructure.js'
import { buildingData } from '../../src/data/buildingData.js'

const OWNERS = ['player1', 'player2', 'player3', 'player4']
const PAYLOADS = [
  ['civilianSolarArray', 'tc.orbit.solar', 2],
  ['civilianComputeStation', 'tc.orbit.compute', 2],
  ['civilianEarthObservation', 'tc.orbit.observation', 3],
  ['civilianBroadbandRelay', 'tc.orbit.broadband', 2]
]
const building = (owner, type, extra = {}) => ({ owner, type, health: 500, constructionFinished: true, ...extra })

function research(owner, ...projects) {
  for (const project of projects) expect(applyPerkPurchase(owner, project)).toEqual({ ok: true })
}

describe('owner-independent research entitlement', () => {
  beforeEach(() => {
    resetPerkState()
    gameState.humanPlayer = 'player1'
    gameState.buildings = []
  })

  it.each(OWNERS)('[U14970] charges the same research stars and enforces the same facilities for %s', owner => {
    const otherOwner = OWNERS.find(candidate => candidate !== owner)
    const buildings = gameState.buildings
    buildings.push(building(otherOwner, 'technologyResearchCenter'))
    grantPerkStars({ owner }, 18)
    expect(canPurchasePerk(owner, 'tc.foundation')).toEqual({ ok: false, reason: 'noResearchCenter' })

    const center = building(owner, 'technologyResearchCenter')
    buildings.push(center)
    expect(canPurchasePerk(owner, 'tc.orbit')).toEqual({ ok: false, reason: 'missingPrerequisite' })
    research(owner, 'tc.foundation', 'tc.autonomy', 'tc.orbit')
    expect(getPerkLedger(owner).available).toBe(9)
    expect(getPerkLedger(otherOwner).available).toBe(0)
    for (const type of ['aiCenter', 'spaceshipFactory']) {
      expect(getAdvancedBuildingRequirement(type, buildings, owner)).toBe('')
      expect(getAdvancedBuildingRequirement(type, buildings, otherOwner)).not.toBe('')
    }
    expect(getAdvancedBuildingRequirement('rocketLaunchBase', buildings, owner)).toMatch(/Radar Station/)
    buildings.push(building(owner, 'radarStation'))
    expect(getAdvancedBuildingRequirement('rocketLaunchBase', buildings, owner)).toBe('')

    const launchBase = building(owner, 'rocketLaunchBase')
    const factory = building(owner, 'spaceshipFactory')
    let stars = 9
    for (const [type, perk, cost] of PAYLOADS) {
      expect(getAdvancedBuildingRequirement(type, buildings, owner)).toMatch(/^Research /)
      expect(applyPerkPurchase(owner, perk, cost + 1)).toEqual({ ok: false, reason: 'unknown' })
      expect(applyPerkPurchase(owner, perk, cost)).toEqual({ ok: true })
      stars -= cost
      expect(getPerkLedger(owner).available).toBe(stars)
      expect(getAdvancedBuildingRequirement(type, buildings, owner)).toMatch(/operational/)
    }
    expect(stars).toBe(0)
    expect(getPerkLedger(otherOwner).owned).toEqual([])

    buildings.push(launchBase, factory)
    for (const [type] of PAYLOADS) expect(getAdvancedBuildingRequirement(type, buildings, owner)).toBe('')
    center.powerDisconnected = true
    for (const [type] of PAYLOADS) expect(getAdvancedBuildingRequirement(type, buildings, owner)).toMatch(/Technology Research Center/)
  })

  it.each(OWNERS)('[U14971] excludes unfinished, sold, dead and disconnected research prerequisites for %s', owner => {
    const otherOwner = OWNERS.find(candidate => candidate !== owner)
    const radar = building(owner, 'radarStation')
    const command = building(owner, 'commandCenter')
    const buildings = gameState.buildings
    buildings.push(radar, command, building(otherOwner, 'radarStation'), building(otherOwner, 'commandCenter'))
    expect(hasResearchCenterPrerequisites(buildings, owner)).toBe(true)
    for (const unavailable of [{ constructionFinished: false }, { isBeingSold: true }, { health: 0 }, { powerDisconnected: true }]) {
      Object.assign(radar, unavailable)
      expect(hasResearchCenterPrerequisites(buildings, owner)).toBe(false)
      expect(computeAvailableBuildingTypes(buildings, [], owner).has('technologyResearchCenter')).toBe(false)
      Object.assign(radar, { constructionFinished: true, isBeingSold: false, health: 500, powerDisconnected: false })
      Object.assign(command, unavailable)
      expect(hasResearchCenterPrerequisites(buildings, owner)).toBe(false)
      Object.assign(command, { constructionFinished: true, isBeingSold: false, health: 500, powerDisconnected: false })
    }
    const center = building(owner, 'technologyResearchCenter', { constructionFinished: false })
    buildings.push(center)
    grantPerkStars({ owner }, 6)
    expect(canPurchasePerk(owner, 'tc.foundation').reason).toBe('noResearchCenter')
    expect(applyPerkPurchase(owner, 'tc.foundation').ok).toBe(false)
    // Existing ordinary non-research service predicate must stay unchanged.
    expect(hasOperationalBuilding(buildings, 'technologyResearchCenter', owner)).toBe(true)
    delete center.constructionFinished // legacy snapshot
    research(owner, 'tc.foundation', 'tc.orbit')
    expect(getAdvancedBuildingRequirement('spaceshipFactory', buildings, owner)).toBe('')
    center.constructionFinished = false
    expect(getAdvancedBuildingRequirement('spaceshipFactory', buildings, owner)).toMatch(/Technology Research Center/)
  })

  it('[U14972] rejects unfinished and foreign orbital prerequisites for the same owner without a physical payload placement', () => {
    const owner = 'player2'
    const buildings = gameState.buildings
    buildings.push(building(owner, 'technologyResearchCenter'), building(owner, 'radarStation'))
    grantPerkStars({ owner }, 18)
    research(owner, 'tc.foundation', 'tc.autonomy', 'tc.orbit', ...PAYLOADS.map(([, perk]) => perk))
    const launchBase = building(owner, 'rocketLaunchBase', { constructionFinished: false })
    const factory = building(owner, 'spaceshipFactory', { constructionFinished: false })
    buildings.push(launchBase, factory, building('player1', 'rocketLaunchBase'), building('player1', 'spaceshipFactory'))
    for (const [type] of PAYLOADS) expect(getAdvancedBuildingRequirement(type, buildings, owner)).toMatch(/operational/)
    launchBase.constructionFinished = true
    for (const [type] of PAYLOADS) expect(getAdvancedBuildingRequirement(type, buildings, owner)).toMatch(/Spaceship Factory/)
    factory.constructionFinished = true
    for (const [type] of PAYLOADS) expect(getAdvancedBuildingRequirement(type, buildings, owner)).toBe('')
    const mapPlacementTypes = computeAvailableBuildingTypes(buildings, [], owner)
    // All real already-entitled ordinary infrastructure remains available; abstract
    // purchases must never be treated as nominal one-tile map buildings.
    for (const type of ['rocketLaunchBase', 'spaceshipFactory', 'aiCenter', 'civilianReceiverStation']) expect(mapPlacementTypes.has(type)).toBe(true)
    for (const [type] of PAYLOADS) expect(mapPlacementTypes.has(type)).toBe(false)
    launchBase.powerDisconnected = true
    for (const [type] of PAYLOADS) expect(getAdvancedBuildingRequirement(type, buildings, owner)).toMatch(/Rocket Launch Base/)
  })

  it.each(OWNERS)('[U14973] only offers existing own entitled infrastructure in an ordinary idle construction slot for %s', owner => {
    const otherOwner = OWNERS.find(candidate => candidate !== owner)
    const buildings = gameState.buildings
    buildings.push(building(owner, 'technologyResearchCenter'), building(otherOwner, 'aiCenter'))
    const next = budget => nextOrdinaryResearchInfrastructure(buildings, owner, budget ?? 50000)
    expect(next()).toBe(null)
    grantPerkStars({ owner }, 9)
    research(owner, 'tc.foundation', 'tc.autonomy', 'tc.orbit')
    expect(next(buildingData.aiCenter.cost + buildingData.powerPlant.cost - 1)).toBe(null)
    expect(next()).toBe('aiCenter')
    buildings.push(building(owner, 'aiCenter', { constructionFinished: false }))
    expect(next()).toBe('spaceshipFactory') // no owned completed radar yet
    buildings.push(building(owner, 'spaceshipFactory'), building(owner, 'radarStation'))
    expect(next()).toBe('rocketLaunchBase')
    buildings.push(building(owner, 'rocketLaunchBase'))
    expect(next()).toBe(null)
    // Destruction may free a slot; disconnected facilities are not duplicated.
    buildings.find(b => b.type === 'aiCenter' && b.owner === owner).health = 0
    expect(next()).toBe('aiCenter')
    buildings.find(b => b.type === 'technologyResearchCenter' && b.owner === owner).powerDisconnected = true
    expect(next()).toBe(null)
  })

})
