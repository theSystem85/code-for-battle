// FEAT-e6a3c5c043fb65f9e0bc75478224f3d7 enemy ammo economy
import { buildingData } from '../../data/buildingData.js'
import { AMMO_TYPE_IDS } from './catalog.js'
import { ownerHasFilledSilo, startAmmoBatch, sumDepotStores, totalOwnerSulfurTnt } from './economy.js'
import { ensureAmmoEconomy } from './simulation.js'
import { ensureTruckCargo } from './truck.js'

export function planAiAmmoBuildings(aiBuildings, budget) {
  const hasFactory = aiBuildings.some(building => building.type === 'ammunitionFactory')
  const siloCount = aiBuildings.filter(building => building.type === 'sulfurSilo').length
  const hasDepot = aiBuildings.some(building => building.type === 'ammunitionDepot')
  if (hasFactory && siloCount < 1 && budget >= buildingData.sulfurSilo.cost) {
    return { buildingType: 'sulfurSilo', cost: buildingData.sulfurSilo.cost }
  }
  if (hasFactory && !hasDepot && budget >= buildingData.ammunitionDepot.cost) {
    return { buildingType: 'ammunitionDepot', cost: buildingData.ammunitionDepot.cost }
  }
  if (hasFactory && siloCount < 2 && totalOwnerSulfurTnt(aiBuildings, aiBuildings[0]?.owner) > 0 && budget >= buildingData.sulfurSilo.cost) {
    return { buildingType: 'sulfurSilo', cost: buildingData.sulfurSilo.cost }
  }
  return null
}

export function updateAiAmmoProduction(aiPlayerId, buildings, units, now = 0) {
  const economy = ensureAmmoEconomy()
  if (economy.legacyFreeResupply) return
  const ownerBuildings = (buildings || []).filter(building => building.owner === aiPlayerId && building.health > 0)
  const factory = ownerBuildings.find(building => building.type === 'ammunitionFactory')
  if (!factory || !ownerHasFilledSilo(ownerBuildings, aiPlayerId)) return
  const ownerState = economy.owners[aiPlayerId]
  if (ownerState?.batches?.length) return
  const depot = sumDepotStores(ownerBuildings, aiPlayerId)
  const needed = AMMO_TYPE_IDS.find(typeId => (depot[typeId] || 0) < 8) || 'tankShell120'
  startAmmoBatch({
    economy,
    buildings: ownerBuildings,
    owner: aiPlayerId,
    ammoType: needed,
    factory,
    now
  })
  for (const truck of units || []) {
    if (truck.owner === aiPlayerId && truck.type === 'ammunitionTruck') ensureTruckCargo(truck)
  }
}
