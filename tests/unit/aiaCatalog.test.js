import { describe, it, expect } from 'vitest'

import '../setup.js'
import {
  AIA_TOPICS,
  AIA_ACTIONS,
  AIA_TOPIC_IDS,
  AIA_ACTION_IDS,
  getAiaTopic,
  getAiaAction,
  sanitizeAiaModelTurn,
  AIA_MAX_TOPICS_PER_TURN,
  AIA_MAX_ACTIONS_PER_TURN
} from '../../src/aia/aiaCatalog.js'

describe('AIA finite topic and action catalog', () => {
  it('[U11424] exposes only ordinary economy/service topics', () => {
    expect(AIA_TOPIC_IDS).toEqual(['economy', 'power', 'services', 'progress', 'next-step'])
    for (const topic of AIA_TOPICS) {
      expect(getAiaTopic(topic.id)).toBe(topic)
      expect(topic.description).toBeTruthy()
    }
    expect(getAiaTopic('attack-enemy')).toBeNull()
  })

  it('[U11425] exposes only finite safe actions without combat semantics', () => {
    expect(AIA_ACTION_IDS).toContain('open-settings')
    expect(AIA_ACTION_IDS).toContain('queue-power-plant')
    expect(AIA_ACTION_IDS).toContain('queue-ore-refinery')
    expect(AIA_ACTION_IDS).toContain('request-repair')
    expect(AIA_ACTION_IDS).toContain('request-refuel')
    const joined = AIA_ACTION_IDS.join(' ').toLowerCase()
    expect(joined).not.toMatch(/attack|target|weapon|move|combat|kill|destroy/)
    for (const action of AIA_ACTIONS) {
      expect(getAiaAction(action.id)).toBe(action)
      expect(action.label).toBeTruthy()
    }
  })

  it('[U11426] sanitizes model turns down to known ids with bounded counts', () => {
    const turn = sanitizeAiaModelTurn({
      topics: ['economy', 'economy', 'attack-plan', 'power', 'services', 'progress', 'next-step'],
      actions: ['queue-ore-refinery', 'launch-nuke', 'open-settings', 'request-refuel'],
      emphasis: 'wild'
    })
    expect(turn.topics).toEqual(['economy', 'power', 'services', 'progress', 'next-step'].slice(0, AIA_MAX_TOPICS_PER_TURN))
    expect(turn.actions).toEqual(['queue-ore-refinery', 'open-settings', 'request-refuel'])
    expect(turn.emphasis).toBe('neutral')
  })

  it('[U11427] caps topic and action counts', () => {
    const turn = sanitizeAiaModelTurn({
      topics: AIA_TOPIC_IDS.slice(),
      actions: AIA_ACTION_IDS.slice(0, 8)
    })
    expect(turn.topics).toHaveLength(AIA_MAX_TOPICS_PER_TURN)
    expect(turn.actions).toHaveLength(AIA_MAX_ACTIONS_PER_TURN)
  })

  it('[U11428] rejects malformed turns', () => {
    expect(sanitizeAiaModelTurn(null)).toBeNull()
    expect(sanitizeAiaModelTurn('economy')).toBeNull()
    expect(sanitizeAiaModelTurn({ topics: 'economy', actions: 4 })).toEqual({ topics: [], actions: [], emphasis: 'neutral' })
  })
})
