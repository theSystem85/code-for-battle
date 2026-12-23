import { describe, expect, it, vi } from 'vitest'
import { runMcpProductionBatch, supportsMcpProductionCount } from '../../src/input/mcpProductionBatch.js'

describe('bounded MCP own service production count', () => {
  it('[U09740] permits one normal action and up to eight own service unit actions only', () => {
    for (const count of [0, -1, 2.5, 9, '4']) expect(supportsMcpProductionCount('unit', 'harvester', count)).toBe(false)
    expect(supportsMcpProductionCount('unit', 'harvester', 8)).toBe(true)
    expect(supportsMcpProductionCount('building', 'powerPlant', 2)).toBe(false)
    expect(supportsMcpProductionCount('building', 'powerPlant', 1)).toBe(true)
  })
  it('[U09741] reports accepted count, final queue and first stopping reason without retrying', () => {
    const activate = vi.fn(i => i === 2 ? { error: 'QUEUE_LIMIT' } : { queued: 19 + i })
    expect(runMcpProductionBatch(4, activate)).toEqual({ requested: 4, accepted: 2, queued: 20, reason: 'QUEUE_LIMIT' })
    expect(activate).toHaveBeenCalledTimes(3)
    expect(runMcpProductionBatch(4, i => ({ queued: i + 1 }))).toEqual({ requested: 4, accepted: 4, queued: 4, reason: null })
  })
})
