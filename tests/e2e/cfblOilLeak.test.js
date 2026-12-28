import { expect, test } from '@playwright/test'
import { prepareRegressionScenario } from './helpers/regressionScenario.js'

test('[E99881] a CFBL oil leak maintenance rule requests fuel for the affected friendly vehicle', async({ page }) => {
  await prepareRegressionScenario(page, 821, 64, 90000)
  const result = await page.evaluate(async() => {
    const { createUnit, updateUnitOccupancy } = await import('/src/units.js')
    const { createBuilding, placeBuilding } = await import('/src/buildings.js')
    const { setAutomationPerkMode } = await import('/src/perks/perkState.js')
    const { saveAutomationSource, applyPolicyToUnit } = await import('/src/policies/policyStore.js')
    const { updateUnitPolicies } = await import('/src/policies/policyEngine.js')
    const { observeOilLeak } = await import('/src/game/oilTrails.js')
    const gs = window.gameState
    const owner = window.__regression.human
    const cc = Object.assign(createBuilding('commandCenter', 30, 30), { owner, constructionFinished: true })
    gs.buildings.push(cc)
    placeBuilding(cc, gs.mapGrid, gs.occupancyMap, { recordTransition: false })
    setAutomationPerkMode('allUnlocked')
    const unit = createUnit({ owner, id: owner }, 'harvester', 21, 21)
    const tanker = createUnit({ owner, id: owner }, 'tankerTruck', 24, 21)
    for (const entity of [unit, tanker]) {
      gs.units.push(entity)
      updateUnitOccupancy(entity, -1, -1, gs.occupancyMap)
    }
    unit.gas = unit.maxGas / 2
    const saved = saveAutomationSource(owner, { id: 'oil-maintenance-fixture', name: 'Refuel leaking vehicle',
      source: `control unit {
        scope individual;
        run continuous;
        start 1;
        state 1 { do wait; if (oilLeaking() and fuel().relative < 1) goto 2; }
        state 2 { do requestRefill(resource=fuel); if (not oilLeaking()) goto 1; }
      }` })
    if (!saved.ok) throw new Error(JSON.stringify(saved))
    const bound = applyPolicyToUnit(owner, unit, 'oil-maintenance-fixture')
    if (!bound.ok) throw new Error(JSON.stringify(bound))
    const context = { units: gs.units, mapGrid: gs.mapGrid, buildings: gs.buildings, factories: gs.factories, commands: window.unitCommandsHandler }
    let time = gs.simulationTime || 1000
    const tick = () => updateUnitPolicies(gs.units, context, time += 2500)
    observeOilLeak(unit, gs, gs.mapGrid, () => 0)
    tick()
    const before = tanker.utilityQueue?.currentTargetId ?? null
    unit.health -= 1
    observeOilLeak(unit, gs, gs.mapGrid, () => 0)
    tick()
    const after = tanker.utilityQueue?.currentTargetId ?? null
    const revision = unit.policyBindings[0].runtime.steps
    const stateId = unit.policyBindings[0].runtime.currentStateId
    tick()
    return { before, after, unitId: unit.id, leak: unit.oilLeakActive, mode: tanker.utilityQueue?.mode,
      stateId, stillTarget: tanker.utilityQueue?.currentTargetId ?? null, stepped: unit.policyBindings[0].runtime.steps >= revision }
  })
  expect(result.before).toBeNull()
  expect(result.leak).toBe(true)
  expect(result.after).toBe(result.unitId)
  expect(result.mode).toBe('refuel')
  expect(result.stillTarget).toBe(result.unitId)
  expect(result.stateId).toContain(':state:2')
  expect(result.stepped).toBe(true)
})
