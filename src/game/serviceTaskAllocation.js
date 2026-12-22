// TODO: BUG-1541cb0fc75d4c9e972d7038e38d58bb
// Allocate generic game service jobs once per resource, preserving recipient order.
// The caller owns eligibility and existing route planning; no simulation state is mutated.
export function planServiceAssignments(providers, recipients, makePlan) {
  const uniqueProviders = [...new Map(providers.filter(Boolean).map(unit => [unit.id, unit])).values()]
    .sort((a, b) => String(a.id) < String(b.id) ? -1 : String(a.id) > String(b.id) ? 1 : 0)
  const assigned = new Map()
  const simulatedPositions = new Map()
  const seen = new Set()
  const skippedTargets = []
  for (const target of recipients) {
    if (!target?.id) continue
    const key = (target.isWreckTarget ? 'wreck:' : 'unit:') + target.id
    if (seen.has(key)) continue
    seen.add(key)
    let winner = null, winnerPlan = null, bestCount = Infinity
    for (const provider of uniqueProviders) {
      const plan = makePlan(provider, target, simulatedPositions.get(provider.id))
      if (!plan) continue
      const count = assigned.get(provider.id)?.targets.length || 0
      if (count < bestCount || (count === bestCount && plan.cost < winnerPlan.cost)) {
        winner = provider
        winnerPlan = plan
        bestCount = count
      }
    }
    if (!winner) { skippedTargets.push(target); continue }
    if (!assigned.has(winner.id)) assigned.set(winner.id, { unit: winner, targets: [] })
    assigned.get(winner.id).targets.push(target)
    if (winnerPlan.destinationTile) simulatedPositions.set(winner.id, winnerPlan.destinationTile)
  }
  return { assignments: [...assigned.values()], skippedTargets }
}

export function snapshotServiceQueue(unit, restartCurrent = false) {
  const queue = unit?.utilityQueue
  if (!queue) return null
  const targets = (queue.targets || []).map(entry => typeof entry === 'string' ? { id: entry, type: 'unit' } : { ...entry })
  if (restartCurrent && queue.currentTargetId) {
    const current = { id: queue.currentTargetId, type: queue.currentTargetType || 'unit' }
    if (queue.currentTargetAction) current.action = queue.currentTargetAction
    if (!targets.some(entry => entry.id === current.id && entry.type === current.type)) targets.unshift(current)
  }
  return { mode: queue.mode, targets, currentTargetId: restartCurrent ? null : queue.currentTargetId,
    currentTargetType: restartCurrent ? null : queue.currentTargetType,
    currentTargetAction: restartCurrent ? null : queue.currentTargetAction,
    source: queue.source, lockedByUser: queue.lockedByUser === true }
}
