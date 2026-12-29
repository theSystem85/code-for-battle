import { buildingData } from '../data/buildingData.js'
import { effectiveBuildingGridPower } from '../game/buildingPowerDisconnect.js'
import { getCivilianReceiverCapacity, getCivilianReceiverGridFeed, readOwnerReceiverDisplaySnapshot, CIVILIAN_POWER_UNITS_PER_ARRAY } from '../game/civilianReceiver.js'

// Read-only presentation. Use the same effective MW rules as the grid and
// derive only the viewed owner's sources, never an aggregate of other players.
export function energyBreakdown(state) {
  const owner = state.humanPlayer
  const receipt = readOwnerReceiverDisplaySnapshot(state)
  const production = receipt?.grid?.production ?? (state.playerTotalPowerProduction || 0)
  const consumption = receipt?.grid?.consumption ?? (state.playerPowerConsumption || 0)
  const remoteGuest = state.multiplayerSession?.localRole === 'client' && state.multiplayerSession?.isRemote
  const rows = new Map()
  const add = (type, count, active, mw) => {
    const row = rows.get(type) || { type, label: buildingData[type]?.displayName || type, count: 0, active: 0, mw: 0 }
    row.count += count
    row.active += active
    row.mw += mw
    rows.set(type, row)
  }
  if (owner && !state.isSpectator) {
    const normalize = value => value === 'player' ? 'player1' : value
    const owns = value => remoteGuest ? normalize(value) === normalize(owner) : value === owner
    for (const factory of state.factories || []) {
      if (!owns(factory.owner) || !(factory.health > 0)) continue
      const mw = factory.powerDisconnected ? 0 : buildingData.constructionYard.power
      add('constructionYard', 1, mw > 0 ? 1 : 0, mw)
    }
    for (const building of state.buildings || []) {
      if (!owns(building.owner) || !(building.health > 0) || building.isBeingSold ||
          (!(building.power > 0) && !(buildingData[building.type]?.power > 0 && building.type !== 'constructionYard'))) continue
      const mw = effectiveBuildingGridPower(building)
      add(building.type, 1, mw > 0 ? 1 : 0, mw)
    }
    if (!rows.has('powerPlant')) add('powerPlant', 0, 0, 0)
    const capacity = getCivilianReceiverCapacity(state)
    const orbitalMW = remoteGuest ? capacity.available : getCivilianReceiverGridFeed(state, owner)
    const installed = Math.max(capacity.installed, orbitalMW)
    if (installed > 0) {
      add('civilianSolarArray', installed / CIVILIAN_POWER_UNITS_PER_ARRAY, orbitalMW / CIVILIAN_POWER_UNITS_PER_ARRAY, orbitalMW)
    }
  }
  const sources = [...rows.values()]
  // Old/partial guest snapshots or transient rebuilds can omit source data.
  // Keep known rows visible and flag any mismatch with the bar.
  const complete = Boolean(owner && !state.isSpectator && (!remoteGuest || receipt?.grid) && sources.reduce((sum, row) => sum + row.mw, 0) === production)
  return { production, consumption, balance: production - consumption, sources, complete }
}
