import { expect, it } from 'vitest'
import { parseCFBL, toMachine, printCFBL, getCatalog } from '../../src/automation/cfbl/index.js'
import { validatePolicy } from '../../src/policies/policySchema.js'
import { beginUnitScope, measureLeaf } from '../../src/policies/policySensors.js'
import { createPolicyRuntime, stepPolicy } from '../../src/policies/policyStep.js'
import { observeOilLeak } from '../../src/game/oilTrails.js'

const source = `control unit {
  scope individual;
  run continuous;
  start 1;
  state 1 { do wait; if (oilLeaking() and fuel().relative < 1) goto 2; }
  state 2 { do requestRefill(resource=fuel); if (not oilLeaking()) goto 1; }
}`

it('[U99881] exposes the oil status through the shared catalog and safely round-trips the maintenance rule', () => {
  expect(getCatalog('unit').checks.oilLeaking.label).toContain('oil')
  expect(getCatalog('build').checks.oilLeaking).toBeUndefined()
  const parsed = parseCFBL(source)
  expect(parsed.diagnostics).toEqual([])
  expect(parseCFBL(printCFBL(parsed.ast)).diagnostics).toEqual([])
  expect(validatePolicy(toMachine(parsed.ast)).valid).toBe(true)
  expect(parseCFBL(source.replace('requestRefill(resource=fuel)', 'requestRefill(resource=ammo)')).diagnostics.some(d => d.code === 'oil_leak_maintenance')).toBe(true)
})

it('[U99882] observes a new ordinary vehicle leak, issues once, then rearms after the leak clears', () => {
  const state = { simulationTime: 0 }
  const grid = Array.from({ length: 3 }, () => Array.from({ length: 3 }, () => ({ type: 'land' })))
  const unit = { type: 'harvester', x: 32, y: 32, health: 100, maxHealth: 100, gas: 50, maxGas: 100 }
  const policy = toMachine(parseCFBL(source).ast)
  let runtime = createPolicyRuntime(policy)
  const tick = () => {
    beginUnitScope(unit, { mapGrid: grid }, state.simulationTime += 150)
    const result = stepPolicy(policy, runtime, { measure: measureLeaf })
    runtime = result.runtime
    return result.effects
  }
  observeOilLeak(unit, state, grid, () => 0)
  expect(tick()).toEqual([])
  unit.health = 99
  observeOilLeak(unit, state, grid, () => 0)
  expect(tick().map(effect => effect.type)).toEqual(['requestRefill'])
  expect(tick()).toEqual([])
  unit.health = 100
  observeOilLeak(unit, state, grid, () => 0)
  expect(tick()).toEqual([])
  unit.health = 98
  observeOilLeak(unit, state, grid, () => 0)
  expect(tick().map(effect => effect.type)).toEqual(['requestRefill'])
  expect(tick()).toEqual([])
})


it('[U99883] uses leak eligibility instead of a vehicle-type allowlist', () => {
  const condition = { type: 'check', check: 'oilLeaking' }
  const unit = { type: 'genericLogisticsVehicle', health: 99, maxHealth: 100, gas: 50, maxGas: 100, oilLeakActive: true }
  beginUnitScope(unit, { mapGrid: [] }, 0)
  expect(measureLeaf(condition)).toBe(true)
  for (const extra of [{ isAirUnit: true }, { isNaval: true }, { c5Drop: true }, { embarkedOnId: 'other' }, { oilLeakActive: false }, { maxGas: 0 }]) {
    beginUnitScope({ ...unit, ...extra }, { mapGrid: [] }, 0)
    expect(measureLeaf(condition)).toBe(false)
  }
})
