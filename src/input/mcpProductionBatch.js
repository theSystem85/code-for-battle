// A bounded request repeats the normal own-service production button action.
// A batch is not a transaction: report exactly what entered the existing queue.
const batchTypes = new Set(['harvester', 'tankerTruck', 'ambulance', 'fireEngine', 'rescueHelicopter', 'recoveryTank'])
export const MAX_MCP_PRODUCTION_BATCH = 8
export function supportsMcpProductionCount(kind, type, count) {
  return Number.isSafeInteger(count) && count >= 1 && count <= MAX_MCP_PRODUCTION_BATCH &&
    (count === 1 || (kind === 'unit' && batchTypes.has(type)))
}
export function runMcpProductionBatch(requested, activate) {
  let accepted = 0, queued = 0, reason = null
  for (let i = 0; i < requested; i++) {
    const result = activate(i)
    if (result.error) { reason = result.error; break }
    accepted++
    queued = result.queued
  }
  return { requested, accepted, queued, reason }
}
