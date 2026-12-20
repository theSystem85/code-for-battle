// Canonical copy of the fictional retrofit state at save and snapshot boundaries.
export function readCrewlessRetrofitState(unit) {
  const installed = unit?.crewlessInstalled === true
  const order = unit?.crewlessRetrofit
  const isId = value => typeof value === 'string' && value.length > 0 && value.length <= 160
  return {
    crewlessInstalled: installed,
    crewlessCenterId: installed && isId(unit.crewlessCenterId) ? unit.crewlessCenterId : null,
    crewlessActive: installed && isId(unit.crewlessCenterId) && unit.crewlessActive === true,
    crewlessRetrofit: !installed && isId(order?.factoryId) && (order.centerId == null || isId(order.centerId)) &&
      Number.isFinite(order.progressMs) && order.progressMs >= 0
      ? { factoryId: order.factoryId, centerId: order.centerId ?? null, progressMs: order.progressMs } : null
  }
}
