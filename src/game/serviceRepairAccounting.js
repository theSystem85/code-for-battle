import { updateUnitSpeedModifier, getUnitCost } from '../utils.js'
import { playSound } from '../sound.js'

function withdrawRepairFunds(unit, amount, state) {
  if (!unit || amount <= 0) {
    return 0
  }

  const owner = unit.owner
  if (owner === state.humanPlayer) {
    const available = typeof state.money === 'number' ? state.money : 0
    const paid = Math.min(amount, Math.max(0, available))
    if (paid > 0) {
      state.money -= paid
    }
    return paid
  }

  if (Array.isArray(state.factories)) {
    const factory = state.factories.find(f => f && (f.owner === owner || f.id === owner))
    if (factory && typeof factory.budget === 'number' && factory.budget > 0) {
      const paid = Math.min(amount, Math.max(0, factory.budget))
      if (paid > 0) {
        factory.budget -= paid
      }
      return paid
    }
  }

  return 0
}

export function startWorkshopRepair(unit) {
  unit.repairingAtWorkshop = true
  unit.path = []
  unit.moveTarget = null
  // Calculate repair cost (30% of unit cost based on missing health)
  const unitCost = getUnitCost(unit.type)
  const healthPercentageMissing = (unit.maxHealth - unit.health) / unit.maxHealth
  const totalRepairCost = Math.ceil(unitCost * 0.3 * healthPercentageMissing)

  // Initialize repair cost tracking
  unit.workshopRepairCost = totalRepairCost
  unit.workshopRepairPaid = 0
  unit.workshopStartHealth = unit.health

  // Play repair sound when repair starts
  playSound('unit_is_being_repaired', 0.7)

  if (unit.movement) {
    unit.movement.velocity = { x: 0, y: 0 }
    unit.movement.targetVelocity = { x: 0, y: 0 }
    unit.movement.isMoving = false
    unit.movement.currentSpeed = 0
  }
}
export function advanceWorkshopRepair(unit, delta, state) {
  if (unit.health >= unit.maxHealth) return true
  const previousHealth = unit.health
  const healthIncrease = unit.maxHealth * 0.06 * (delta / 1000)
  const desiredHealth = Math.min(previousHealth + healthIncrease, unit.maxHealth)

  const startHealth = typeof unit.workshopStartHealth === 'number'
    ? unit.workshopStartHealth
    : previousHealth
  const totalHealthToRepair = Math.max(0, unit.maxHealth - startHealth)

  let costThisFrame = 0
  if (unit.workshopRepairCost && unit.workshopRepairPaid < unit.workshopRepairCost) {
    const repairedHealth = Math.max(0, desiredHealth - startHealth)
    const repairProgress = totalHealthToRepair > 0 ? repairedHealth / totalHealthToRepair : 1
    const expectedPaid = Math.min(repairProgress * unit.workshopRepairCost, unit.workshopRepairCost)
    costThisFrame = expectedPaid - (unit.workshopRepairPaid || 0)

    if (costThisFrame > 0) {
      const paid = withdrawRepairFunds(unit, costThisFrame, state)
      if (paid > 0) {
        unit.workshopRepairPaid = (unit.workshopRepairPaid || 0) + paid
        unit.totalRepairPaid = (unit.totalRepairPaid || 0) + paid
      }
    }
  }

  let allowedHealth = desiredHealth
  if (unit.workshopRepairCost && unit.workshopRepairCost > 0 && totalHealthToRepair > 0) {
    const paidProgress = Math.min(1, (unit.workshopRepairPaid || 0) / unit.workshopRepairCost)
    const paidHealth = startHealth + totalHealthToRepair * paidProgress
    allowedHealth = Math.min(allowedHealth, paidHealth)
  }

  unit.health = Math.max(previousHealth, Math.min(allowedHealth, unit.maxHealth))
  updateUnitSpeedModifier(unit)
  return unit.health >= unit.maxHealth
}
export function finishOrdinaryRepair(unit) {
  unit.repairingAtWorkshop = false
  unit.returningToWorkshop = false
  delete unit.workshopRepairCost
  delete unit.workshopRepairPaid
  delete unit.workshopStartHealth
}
