export const vehicleFactorySpeedUnitTypes = [
  'tank', 'tank-v2', 'rocketTank', 'tank_v1', 'tank-v3', 'lightTank', 'harvester',
  'ambulance', 'fireEngine', 'flareTank', 'tankerTruck', 'ammunitionTruck', 'recoveryTank', 'howitzer',
  'mineLayer', 'mineSweeper'
]

/** Production duration in simulation milliseconds, shared by queues and card estimates. */
export function getProductionDuration(cost, isBuilding, multiplier = 1, powerModifier = 1) {
  const baseDuration = isBuilding ? 750 : 3000
  return baseDuration * (cost / 500) / multiplier / powerModifier
}

// IMP-962fdc103f924c51adb498d7642f006a: economy-only throughput. An empty grid can still build its way back to power.
export function gridProductionRate(supply, demand) {
  return Number.isFinite(supply) && Number.isFinite(demand) && demand > 0
    ? Math.max(0.1, Math.min(1, supply / demand)) : 1
}

export function ownerProductionRate(state, owner) {
  const rate = state.productionRateByOwner?.[owner === 'player' ? 'player1' : owner]
  if (Number.isFinite(rate)) return Math.max(0.1, Math.min(1, rate))
  if (owner === state.humanPlayer && state.playerPowerSupply < 0 && Number.isFinite(state.playerBuildSpeedModifier))
    return Math.max(0.1, Math.min(1, state.playerBuildSpeedModifier))
  return 1
}

export function syncProductionClock(clock, timestamp, rate) {
  const previous = clock.powerRate ?? 1
  if (previous === rate && Number.isFinite(clock.duration) && clock.duration > 0) return
  const completed = Number.isFinite(clock.duration) && clock.duration > 0
    ? Math.max(clock.progress || 0, (timestamp - clock.startTime) / clock.duration) : clock.progress || 0
  const base = Number.isFinite(clock.duration) && clock.duration > 0 ? clock.duration * previous : clock.baseDuration || 10000
  clock.duration = base / rate
  clock.startTime = timestamp - Math.min(1, Math.max(0, completed)) * clock.duration
  clock.powerRate = rate
}

export function syncFactoryProduction(factory, lane, timestamp, rate) {
  const durationKey = lane + 'Duration'
  const startKey = lane + 'StartTime'
  const rateKey = lane + 'PowerRate'
  if (!(factory[durationKey] > 0) || !Number.isFinite(factory[startKey])) return
  const clock = { duration: factory[durationKey], startTime: factory[startKey], powerRate: factory[rateKey] }
  syncProductionClock(clock, timestamp, rate)
  factory[durationKey] = clock.duration
  factory[startKey] = clock.startTime
  factory[rateKey] = clock.powerRate ?? rate
}
