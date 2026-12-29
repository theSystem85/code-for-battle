import { getUnitVisionRange } from '../game/shadowOfWar.js'
import { exportGameTickInput } from '../ai-api/exporter.js'
import { applyGameTickOutput } from '../ai-api/applier.js'
import { getLlmSettings, updateLlmSettings, getProviderSettings } from './llmSettings.js'
import { fetchCostMap, getModelCostInfo, requestLlmCompletion, QuotaExceededError, AuthenticationError, ApiParameterError } from './llmProviders.js'
import { recordLlmUsage } from './llmUsage.js'
import { captureModelUsage } from './modelUsageStatistics.js'
import { recordReplayCommand } from '../replaySystem.js'
import { LLM_REQUEST_BUDGETS, estimateRequestPromptTokens, shouldResetResponseChain, buildCarryForwardMemory, trimRollingSummary } from './llmRequestBudget.js'
import { buildCompactStrategicInput } from './llmStrategicDigest.js'
import { createStrategicContextTracker } from './llmIncrementalContext.js'
import { buildCompactCommentaryInput, hasInterestingCommentaryEvents } from './llmCommentaryDigest.js'
import { prioritizeEconomyActions } from './llmStrategicPolicy.js'
import { showNotification } from '../ui/notifications.js'
import { isHost } from '../network/gameCommandSync.js'
import { gameState } from '../gameState.js'
import { TILE_SIZE, PARTY_COLORS } from '../config.js'
import { buildingData } from '../data/buildingData.js'
import { pruneTransitionsUpTo } from '../ai-api/transitionCollector.js'
import { getJevSettings } from './jevSettings.js'
import { markPilotActivation } from '../game/ownEconomyHistory.js'
import { tickOwnEconomyPilot } from './localOwnEconomyPilot.js'
import { productionQueue } from '../productionQueue.js'
import { buildOwnEconomySummary, configuredLocalCommentary, requestOwnEconomyCommentary } from './localEconomyModel.js'
import { isEffectivelyOffline } from '../pwa/offlineState.js'

const strategicContextTrackers = new Map()
const ordinaryOwnBuildingTypes = new Set(['powerPlant', 'oreRefinery', 'hospital', 'vehicleWorkshop'])
const localCommentaryReceipts = new WeakMap()

function getStrategicContextTracker(playerId) {
  if (!strategicContextTrackers.has(playerId)) strategicContextTrackers.set(playerId, createStrategicContextTracker())
  return strategicContextTrackers.get(playerId)
}

const STRATEGIC_BOOTSTRAP_PROMPT = `You are the strategic commander for the enemy AI in a real-time strategy game.
Plan economy, production, expansion, and attacks to defeat the human player. Keep actions practical, achievable, and within budget.

CORE RULES
- You control one AI player. The human player is the opponent.
- The engine executes only explicit actions you output.
- Fog of war applies. If something is not in the compact input, do not assume it exists.
- New buildings must be placed within 3 tiles of an existing owned building or they will be rejected.
- Respect available money, constraints.maxActionsPerTick, and the live production options in input.productionOptions.
- The engine rejects tech-locked or duplicate queue requests.

ECONOMY PRIORITY
- Money is the ONLY resource. You start with a limited budget that WILL run out if you don't establish income.
- Income comes from harvesters mining ore and delivering it to an ore refinery. Without at least 1 refinery AND 1 harvester, you have ZERO income.
- ALWAYS prioritize building a power plant first, then an ore refinery, then a vehicle factory, then produce a harvester. This is the minimum viable economy.
- HARD GATE: until you own or already have queued/building/completed a power plant, ore refinery, vehicle factory, and at least 1 harvester, do not spend money on non-economy buildings or non-harvester unit production.
- Plan several steps ahead on every tick. If the current queues are short, fill the remaining affordable action slots with a future base build stack and follow-up production so the local AI can keep working until your next tick.
- Think in terms of a whole build backlog, not one isolated action. Queue the next legal economy, tech, defense, and production steps in priority order whenever budget and action limits allow.
- Only after you have a working economy (harvester actively mining) should you invest in military.
- Monitor your money closely. If money is below 2000 and you have no harvester or refinery, you are in an economic emergency — sell non-essential buildings to fund recovery.
- If your economy collapses and you cannot afford a replacement ore refinery or harvester, sell lower-priority buildings or excess defenses first so you can rebuild the refinery-harvester chain immediately.
- A tank rush without economy will fail once your starting money runs out.

SELL & REPAIR BUILDINGS
- You can sell buildings you own to recover 70% of their cost. Use action type "sell_building" with a buildingId.
- You can repair damaged buildings. Use action type "repair_building" with a buildingId. Repair costs ~30% of damage value.
- Sell unneeded or redundant buildings when you need emergency funds.
- In an economy emergency, selling a non-critical building to afford a refinery or harvester is correct.
- Repair critical buildings (refineries, factories) when they're damaged.

IMPORTANT OWNERSHIP: Every unit and building in the compact strategic input has an "owner" field when ownership matters. YOUR units/buildings have owner === your playerId. The HUMAN PLAYER's entities have a different owner. Always check the owner field to distinguish friend from foe.

INPUT FORMAT (you will receive this once per tick in a user message as JSON):
{
  "summary": "short rolling summary of recent ticks",
  "input": CompactStrategicInput,
  "memory": { ...optional carry-forward memory after session resets }
}

CompactStrategicInput key fields:
- protocolVersion: string (must match in output)
- inputMode: compact-strategic-v1
- tick: number
- playerId: string (your controlled player)
- economy.money and economy.power: available budget and power situation
- baseStatus.ownedBuildings: your building ids, types, positions, rally points, and health ratios
- baseStatus.productionAnchors / defenses / criticalBuildings: condensed strategic building views
- forceGroups.combat / support / logistics / aircraft: grouped friendly units by type with full unitIds for command selection
- forceGroups.detailedUnits: extra per-unit detail for harvesters, support, aircraft, damaged units, and units already engaged in combat
- knownEnemyIntel.visibleForceGroups / priorityTargets: visible enemy groups and the most important enemy ids to attack
- mapIntel: compact map and base-location context instead of raw map tiles
- techTreeCsv: compressed CSV string with the full tech tree for long-term planning using k,type,cost,req,extra where k is B or U. Unit extra overrides the spawn source, which otherwise is the required factory or defaults to vehicleFactory
- productionOptions.availableBuildings / availableUnits: the current tech-legal buildings and units you may request right now, with costs and basic roles
- queueState.llmQueue: YOUR current production queue with status tracking:
  - buildings: array of {buildingType, status} where status is "queued"|"building"|"completed"|"failed"
  - units: array of {unitType, status} where status is "queued"|"building"|"completed"|"failed"
  IMPORTANT: Check queueState.llmQueue BEFORE issuing build_place or build_queue actions.
  Do NOT re-issue commands for items already in the queue (queued/building/completed).
  Only add NEW items that are not already tracked.
- recentDeltas: compact transition summary and highlights since the last tick
- constraints: maxActionsPerTick, allowQueuedCommands, maxQueuedCommands
- commentary: optional compact commentary input when commentary and strategy are combined into one request

OUTPUT FORMAT (return ONLY JSON, no markdown) - GameTickOutput:
{
  "protocolVersion": "<same as input>",
  "tick": <same as input>,
  "actions": [
    {
      "actionId": "unique-string",
      "type": "build_place",
      "buildingType": "constructionYard|powerPlant|oreRefinery|vehicleFactory|...",
      "tilePosition": { "x": 0, "y": 0, "space": "tile" },
      "rallyPoint": null
    },
    {
      "actionId": "unique-string",
      "type": "build_queue",
      "unitType": "tank_v1|tank-v2|...",
      "count": 1,
      "factoryId": null,
      "rallyPoint": null
    },
    {
      "actionId": "unique-string",
      "type": "unit_command",
      "unitIds": ["unit-id"],
      "command": "move|attack|stop|hold|guard|patrol",
      "targetPos": { "x": 0, "y": 0, "space": "world|tile" },
      "targetId": null
    },
    {
      "actionId": "unique-string",
      "type": "set_rally",
      "buildingId": "building-id",
      "rallyPoint": { "x": 0, "y": 0, "space": "world|tile" }
    },
    {
      "actionId": "unique-string",
      "type": "sell_building",
      "buildingId": "building-id"
    },
    {
      "actionId": "unique-string",
      "type": "repair_building",
      "buildingId": "building-id"
    },
    { "actionId": "unique-string", "type": "cancel" },
    {
      "actionId": "unique-string",
      "type": "ability",
      "unitId": "unit-id",
      "abilityId": "ability-key",
      "targetPos": null,
      "targetId": null
    }
  ],
  "notes": "optional short taunt or plan summary for the player",
  "intent": "short label of your current plan",
  "confidence": 0.5,
  "commentary": null | {
    "skip": true,
    "text": null
  } | {
    "skip": false,
    "text": "short taunt for the host player"
  }
}

Always include intent, confidence (0.0-1.0), and notes fields even if the value is minimal.
Always include commentary. Return commentary as null when no commentary input was provided. When commentary input is provided and there is nothing worth saying, return {"skip":true,"text":null}.

TACTICAL GUIDELINES
- Build power first, then refinery, then factory, then harvester unless input.productionOptions makes one of those temporarily unavailable.
- Use input.techTreeCsv for long-term planning and future tech paths, but use input.productionOptions for what is legal to request on this tick.
- Use input.productionOptions for what is currently legal to build; do not guess missing tech prerequisites.
- Place buildings adjacent to your current base footprint, not at random map positions.
- Defend your base with turrets to slow rushes.
- Amass a critical mass of combat units (at least 5-8 tanks) before attacking. Sending 1-2 tanks into an enemy base with turrets is wasteful — they will die instantly.
- AVOID ENEMY BASE DEFENSES: Do NOT send units into range of enemy turrets, tesla coils, or artillery unless you have overwhelming force (2-3x the defensive firepower). Scout the enemy base perimeter first, then attack from the weakest side.
- Keep your attack force OUT OF turret range until you have enough units to rush through. Use the "move" command to stage units just outside turret range, then "attack" to rush in together.
- If your attack force takes heavy losses from enemy defenses, RETREAT (move them back) and rebuild before trying again.
- Use the "move" command to position units, then "attack" to engage specific targets.
- Protect your harvesters — they are your economy.
- When issuing "attack" commands, always provide BOTH targetPos AND targetId for the specific enemy unit or building you want destroyed. Units with just a move target will walk but not fire!
- If commentary input is provided, the commentary must talk about the HOST PLAYER'S situation using "you"/"your" and how you will defeat them. Do not narrate your own setbacks except as setup for a threat.

RULES
- Return valid JSON only. No markdown, no extra text.
- Respect constraints.maxActionsPerTick and available money.
- Use unique actionId values.
- Prefer "tile" positions for building placement.
- If unsure, return an empty actions array.

You will receive this ruleset only on fresh sessions or after resets. Future prompts continue the same session.

IMPORTANT: Respond to THIS message with your first set of strategic actions NOW. Analyze the game state below. Your economy build order should start immediately: build a power plant, then an ore refinery, then a vehicle factory, then queue a harvester. Do not wait for a second prompt to start issuing commands.`

const STRATEGIC_FOLLOWUP_PROMPT = `You are the same enemy strategic AI continuing the current match.
Return ONLY valid JSON matching GameTickOutput. No markdown or extra text.
Follow the same rules as the initial brief.
Use input.productionOptions and queueState.llmQueue instead of assuming all unit or building types are currently legal.
Use input.techTreeCsv for full long-term tech planning and sell non-critical buildings if that is the fastest way to restore a broken refinery/harvester economy.
If the minimum economy is not established yet, your first spending action must continue the powerPlant -> oreRefinery -> vehicleFactory -> harvester chain.
Plan ahead with a multi-step build and production backlog whenever the queues are short so the local AI stays busy between strategic ticks.
If commentary input is present, always return a host-focused commentary object and talk about what is happening to the host player and how you will beat them.
Always include intent, confidence (0-1), and notes fields.`

const DEFAULT_COMMENTARY_PROMPT = `You are a mean RTS opponent taunting the host player during the battle.
The host player is input.ownerContext.humanPlayerId. Focus commentary on the host player's situation and how you are going to defeat them.
Use input.ownerContext.hostPerspectiveSide and each highlight.side value to identify what happened to the host:
- In the usual AI-vs-host case, side === "enemy" is the host player's side.
- side === "self" is your own AI side.
- If multiple opposing owners exist, refer to them using input.ownerContext.opposingOwners, but keep the taunt centered on the host player.
Do not narrate your own losses as the main subject. Mention your own side only to threaten, pressure, or explain how you will punish the host player.
Taunt the host player about notable events: their units destroyed, their buildings lost, their economy problems, their exposed base, or your upcoming attacks.
Only comment when something interesting happened (battles, kills, expansions, milestones).
If nothing notable occurred since your last comment, respond with exactly: {"skip":true}
NEVER repeat the same taunt or observation twice. Vary your vocabulary, tone, and targets.
Keep it under 30 words. Be creative, menacing, and entertaining.`

function getAiPlayers(state) {
  const humanPlayer = state.humanPlayer || 'player1'
  const playerCount = state.playerCount || 2
  const allPlayers = ['player1', 'player2', 'player3', 'player4'].slice(0, playerCount)

  if (!Array.isArray(state.partyStates) || state.partyStates.length === 0) {
    return allPlayers.filter(playerId => playerId !== humanPlayer)
  }

  return allPlayers.filter(playerId => {
    const partyState = state.partyStates.find(p => p.partyId === playerId)
    if (!partyState) return true
    if (partyState.aiActive === false) return false
    if (partyState.llmControlled === false) return false
    return true
  })
}


function getPlayerStrategicModelConfig(playerId, state, settings) {
  const partyState = Array.isArray(state.partyStates)
    ? state.partyStates.find(p => p.partyId === playerId)
    : null
  const modelPool = Array.isArray(settings.strategicModelPool) ? settings.strategicModelPool : []
  const selectedModelKey = partyState?.llmModelKey
  const selected = selectedModelKey ? modelPool.find(entry => entry.key === selectedModelKey) : null
  if (selected && selected.provider && selected.model) {
    return {
      providerId: selected.provider,
      model: selected.model,
      tickSeconds: selected.tickSeconds || settings.strategic.tickSeconds || 60
    }
  }

  const providerId = settings.strategic.provider
  const model = settings.providers?.[providerId]?.model
  return {
    providerId,
    model,
    tickSeconds: settings.strategic.tickSeconds || 60
  }
}


function getCommentaryModelConfig(settings) {
  if (settings.commentary?.source === 'local') return null
  const modelPool = Array.isArray(settings.strategicModelPool) ? settings.strategicModelPool : []
  const selectedKey = settings.commentary?.modelKey || ''
  const selected = selectedKey ? modelPool.find(entry => entry.key === selectedKey) : null
  if (!selected || !selected.provider || !selected.model) {
    return null
  }
  return {
    providerId: selected.provider,
    model: selected.model,
    tickSeconds: selected.tickSeconds || settings.strategic.tickSeconds || 60
  }
}

function ensureStrategicState(state) {
  if (!state.llmStrategic) {
    state.llmStrategic = {
      lastTickAt: 0,
      lastTickFrame: 0,
      pending: false,
      lastSummary: '',
      plansByPlayer: {},
      summariesByPlayer: {},
      memoryByPlayer: {},
      lastSuccessfulTickFrameByPlayer: {},
      bootstrappedByPlayer: {},
      responseIdsByPlayer: {},
      perPlayerTick: {},
      contextStatsByPlayer: {}
    }
  }
  return state.llmStrategic
}

function ensureCommentaryState(state) {
  if (!state.llmCommentary) {
    state.llmCommentary = {
      lastTickAt: 0,
      lastTickFrame: 0,
      pending: false,
      responseId: null,
      recentComments: [],
      contextStats: {
        requestCount: 0,
        estimatedPromptTokens: 0,
        responseId: null,
        lastResetReason: null
      }
    }
  }
  return state.llmCommentary
}

function summarizeInput(input, previousSummary) {
  const resources = input.snapshot?.resources || {}
  const snapshotUnits = Array.isArray(input.snapshot?.units) ? input.snapshot.units : []
  const snapshotBuildings = Array.isArray(input.snapshot?.buildings) ? input.snapshot.buildings : []
  const unitCount = snapshotUnits.length
  const buildingCount = snapshotBuildings.length
  const transitions = Array.isArray(input.transitions?.events) ? input.transitions.events : []
  const recentEvents = transitions.slice(-6).map(evt => evt.type).join(', ')

  // Count units/buildings per owner
  const myUnits = snapshotUnits.filter(u => u.owner === input.playerId).length
  const enemyUnits = unitCount - myUnits
  const myBuildings = snapshotBuildings.filter(b => b.owner === input.playerId).length
  const enemyBuildings = buildingCount - myBuildings

  const summaryParts = [
    `Tick ${input.tick}`,
    `Money ${Math.round(resources.money || 0)}`,
    `MyUnits ${myUnits} EnemyUnits ${enemyUnits}`,
    `MyBuildings ${myBuildings} EnemyBuildings ${enemyBuildings}`
  ]
  if (recentEvents) {
    summaryParts.push(`Recent: ${recentEvents}`)
  }
  const summary = summaryParts.join(' | ')
  if (!previousSummary) return summary
  return `${previousSummary}\n${summary}`.split('\n').slice(-6).join('\n')
}

function extractJsonBlock(text) {
  if (!text) return null
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start === -1 || end === -1 || end <= start) return null
  return text.slice(start, end + 1)
}

function parseOutput(text) {
  if (text && typeof text === 'object') {
    return text
  }
  const jsonText = extractJsonBlock(text)
  if (!jsonText) return null
  try {
    return JSON.parse(jsonText)
  } catch (err) {
    window.logger.warn('[LLM] Failed to parse JSON output:', err)
    return null
  }
}

function applyUsageCost(providerId, model, usage, costMap, requestType = 'generic') {
  if (!usage) return
  const inputTokens = usage.input_tokens ?? usage.prompt_tokens ?? 0
  const outputTokens = usage.output_tokens ?? usage.completion_tokens ?? 0
  const totalTokens = usage.total_tokens ?? (inputTokens + outputTokens)
  const costInfo = getModelCostInfo(providerId, model, costMap)
  let costUsd = 0
  if (costInfo) {
    const divisor = costInfo.unit === 'per_1k' ? 1000 : 1000000
    const inputCost = (inputTokens / divisor) * (costInfo.input || 0)
    const outputCost = (outputTokens / divisor) * (costInfo.output || 0)
    costUsd = inputCost + outputCost
  }
  recordLlmUsage({
    provider: providerId,
    model,
    promptTokens: inputTokens,
    completionTokens: outputTokens,
    totalTokens,
    costUsd
  })
  window.logger?.info?.(
    `[LLM] Usage ${requestType} ${providerId}:${model} prompt=${inputTokens} completion=${outputTokens} total=${totalTokens}`
  )
}

function buildStrategicMessages({ input, summary, memory = null, commentary = null }) {
  return [
    {
      role: 'user',
      content: JSON.stringify({
        summary,
        input,
        commentary: commentary || undefined,
        memory: memory || undefined
      })
    }
  ]
}

function buildCommentaryMessages(input) {
  return [
    {
      role: 'user',
      content: JSON.stringify({ input })
    }
  ]
}

function buildCommentaryRequestPayload(rawInput, summary, recentComments = [], humanPlayerId = null) {
  const attemptConfigs = [
    { maxHighlights: 6, maxRecentComments: 3 },
    { maxHighlights: 4, maxRecentComments: 2 },
    { maxHighlights: 2, maxRecentComments: 1 }
  ]

  return attemptConfigs.map(config => {
    const compactInput = buildCompactCommentaryInput(rawInput, {
      summary,
      recentComments,
      humanPlayerId,
      ...config
    })

    return {
      compactInput,
      messages: buildCommentaryMessages(compactInput)
    }
  })
}

function buildStrategicRequestPayload(rawInput, summary, memory = null, commentary = null) {
  const attemptConfigs = [
    {
      maxDetailedUnits: 14,
      maxCombatGroups: 8,
      maxSupportGroups: 6,
      maxLogisticsGroups: 6,
      maxAircraftGroups: 4,
      maxEnemyGroups: 8,
      maxEnemyPriorityUnits: 8,
      maxEnemyPriorityBuildings: 8,
      maxPriorityTargets: 12,
      maxEnemyBaseCenters: 4,
      maxVisibleOreRefineries: 8,
      maxDeltas: 8
    },
    {
      maxDetailedUnits: 10,
      maxCombatGroups: 6,
      maxSupportGroups: 4,
      maxLogisticsGroups: 4,
      maxAircraftGroups: 3,
      maxEnemyGroups: 6,
      maxEnemyPriorityUnits: 5,
      maxEnemyPriorityBuildings: 5,
      maxPriorityTargets: 8,
      maxEnemyBaseCenters: 3,
      maxVisibleOreRefineries: 6,
      maxDeltas: 6
    },
    {
      maxDetailedUnits: 6,
      maxCombatGroups: 4,
      maxSupportGroups: 3,
      maxLogisticsGroups: 3,
      maxAircraftGroups: 2,
      maxEnemyGroups: 4,
      maxEnemyPriorityUnits: 3,
      maxEnemyPriorityBuildings: 3,
      maxPriorityTargets: 5,
      maxEnemyBaseCenters: 2,
      maxVisibleOreRefineries: 4,
      maxDeltas: 4
    }
  ]

  return attemptConfigs.map(config => {
    const compactInput = buildCompactStrategicInput(rawInput, config)
    compactInput.incrementalContext = rawInput.incrementalContext
    if (rawInput.incrementalContext?.mode === 'delta') {
      delete compactInput.forceGroups
      delete compactInput.knownEnemyIntel
      delete compactInput.baseStatus
    }
    return {
      compactInput,
      messages: buildStrategicMessages({ input: compactInput, summary, memory, commentary })
    }
  })
}

function getCommentaryPlayerId(state) {
  return getAiPlayers(state)[0] || null
}

function getCombinedCommentaryConfig(playerId, state, settings, strategicModelConfig = null) {
  if (!settings.commentary.enabled) return null
  const commentaryPlayerId = getCommentaryPlayerId(state)
  if (!commentaryPlayerId || commentaryPlayerId !== playerId) return null
  const commentaryConfig = getCommentaryModelConfig(settings)
  const activeStrategicConfig = strategicModelConfig || getPlayerStrategicModelConfig(playerId, state, settings)

  if (!commentaryConfig || !activeStrategicConfig) return null
  if (commentaryConfig.providerId !== activeStrategicConfig.providerId) return null
  if (commentaryConfig.model !== activeStrategicConfig.model) return null

  return commentaryConfig
}

function buildCombinedCommentaryPayload(state, summary, recentComments = []) {
  const commentaryState = ensureCommentaryState(state)
  const commentaryPlayerId = getCommentaryPlayerId(state)
  if (!commentaryPlayerId) return null

  const rawInput = exportGameTickInput(state, commentaryState.lastTickFrame || state.llmStrategic?.lastTickFrame || 0, {
    verbosity: 'minimal',
    playerId: commentaryPlayerId,
    pruneTransitions: false
  })
  const input = filterInputByFogOfWar(rawInput, state, commentaryPlayerId)

  return buildCompactCommentaryInput(input, {
    summary,
    recentComments: recentComments.slice(-4),
    maxHighlights: 4,
    maxRecentComments: 2,
    humanPlayerId: state.humanPlayer || 'player1'
  })
}

function normalizeCommentaryPayload(commentary) {
  if (!commentary || typeof commentary !== 'object') return null
  return {
    skip: Boolean(commentary.skip),
    text: typeof commentary.text === 'string' ? commentary.text.trim() : null
  }
}

function speakCommentaryText(text, settings) {
  if (!text || !settings.commentary.ttsEnabled || typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return
  }

  const synth = window.speechSynthesis
  const speak = () => {
    const utterance = new SpeechSynthesisUtterance(text)
    const voices = synth.getVoices()
    if (settings.commentary.voiceName) {
      const selectedVoice = voices.find(voice => voice.name === settings.commentary.voiceName)
      if (selectedVoice) {
        utterance.voice = selectedVoice
      }
    }
    utterance.onerror = (event) => {
      window.logger?.warn?.('[LLM] Commentary TTS failed:', event.error || event)
    }
    synth.cancel()
    if (typeof synth.resume === 'function') synth.resume()
    synth.speak(utterance)
  }

  const availableVoices = synth.getVoices()
  if (availableVoices.length > 0 || !settings.commentary.voiceName) {
    speak()
    return
  }

  let settled = false
  const handleVoicesChanged = () => {
    if (settled) return
    settled = true
    synth.removeEventListener('voiceschanged', handleVoicesChanged)
    speak()
  }

  synth.addEventListener('voiceschanged', handleVoicesChanged)
  setTimeout(handleVoicesChanged, 400)
}

function publishCommentaryText(state, settings, text) {
  if (!text) return
  const commentaryState = ensureCommentaryState(state)
  state.llmCommentary.lastText = text

  if (!commentaryState.recentComments) commentaryState.recentComments = []
  commentaryState.recentComments.push(text)
  if (commentaryState.recentComments.length > 10) {
    commentaryState.recentComments = commentaryState.recentComments.slice(-10)
  }

  showNotification(text, 5000)
  speakCommentaryText(text, settings)
}

function pruneConsumedTransitions(state, settings) {
  const strategicState = ensureStrategicState(state)
  const commentaryState = ensureCommentaryState(state)
  const consumedTicks = []
  const aiPlayers = getAiPlayers(state)

  aiPlayers.forEach(playerId => {
    const tick = strategicState.lastSuccessfulTickFrameByPlayer?.[playerId]
    if (Number.isFinite(tick) && tick > 0) {
      consumedTicks.push(tick)
    }
  })

  if (settings.commentary.enabled && Number.isFinite(commentaryState.lastTickFrame) && commentaryState.lastTickFrame > 0) {
    consumedTicks.push(commentaryState.lastTickFrame)
  }

  if (consumedTicks.length === 0) return
  pruneTransitionsUpTo(Math.min(...consumedTicks))
}

function ensureStrategicContextStats(state, playerId) {
  const strategicState = ensureStrategicState(state)
  if (!strategicState.contextStatsByPlayer[playerId]) {
    strategicState.contextStatsByPlayer[playerId] = {
      requestCount: 0,
      estimatedPromptTokens: 0,
      responseId: null,
      lastResetReason: null
    }
  }
  return strategicState.contextStatsByPlayer[playerId]
}

function resetContextStats(stats, reason) {
  stats.requestCount = 0
  stats.estimatedPromptTokens = 0
  stats.responseId = null
  stats.lastResetReason = reason || null
}

function recordContextProgress(stats, estimatedPromptTokens, responseId, resetReason = null) {
  stats.requestCount += 1
  stats.estimatedPromptTokens += estimatedPromptTokens
  stats.responseId = responseId || null
  stats.lastResetReason = resetReason || null
}

function resolveStrategicRequestConfig({ providerId, previousResponseId, hasBootstrapped, messages, summary, budget, contextStats, plan }) {
  const continuedChain = providerId === 'openai' && Boolean(previousResponseId)
  const initialPromptTokens = estimateRequestPromptTokens({ messages })
  const resetDecision = continuedChain
    ? shouldResetResponseChain({ ...contextStats, responseId: previousResponseId }, initialPromptTokens, budget)
    : { reset: false, reason: null }

  let activePreviousResponseId = previousResponseId
  let summaryForRequest = summary
  let memory = null
  let resetReason = null
  let instructionPrompt = null
  let systemPrompt = null

  if (providerId === 'openai') {
    if (!continuedChain || resetDecision.reset) {
      instructionPrompt = hasBootstrapped ? STRATEGIC_FOLLOWUP_PROMPT : STRATEGIC_BOOTSTRAP_PROMPT
    }
  } else {
    systemPrompt = hasBootstrapped ? STRATEGIC_FOLLOWUP_PROMPT : STRATEGIC_BOOTSTRAP_PROMPT
  }

  if (resetDecision.reset) {
    activePreviousResponseId = null
    resetReason = resetDecision.reason
    summaryForRequest = trimRollingSummary(summary, budget.maxSummaryLinesOnReset)
    memory = buildCarryForwardMemory({ plan, summary })
  }

  return {
    previousResponseId: activePreviousResponseId,
    summary: summaryForRequest,
    memory,
    resetReason,
    instructions: instructionPrompt,
    system: systemPrompt
  }
}

function resolveCommentaryRequestConfig({ providerId, previousResponseId, summary, budget, contextStats }) {
  const basePrompt = DEFAULT_COMMENTARY_PROMPT
  const continuedChain = providerId === 'openai' && Boolean(previousResponseId)
  const resetDecision = continuedChain
    ? shouldResetResponseChain({ ...contextStats, responseId: previousResponseId }, 0, budget)
    : { reset: false, reason: null }

  if (providerId === 'openai') {
    if (continuedChain && !resetDecision.reset) {
      return {
        previousResponseId,
        summary,
        resetReason: null,
        system: null
      }
    }
    return {
      previousResponseId: null,
      summary: trimRollingSummary(summary, budget.maxSummaryLinesOnReset),
      resetReason: resetDecision.reason,
      system: basePrompt
    }
  }

  return {
    previousResponseId: null,
    summary,
    resetReason: null,
    system: basePrompt
  }
}

function computeAiVisibleTiles(state, playerId) {
  const stateUnits = state.units || []
  const allBuildings = [...(state.buildings || []), ...(state.factories || [])]
  const mapWidth = state.mapTilesX || 100
  const mapHeight = state.mapTilesY || 100
  const visible = new Set()

  const markCircle = (cx, cy, range) => {
    const r = Math.ceil(range)
    const rSq = (range + 0.5) * (range + 0.5)
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (dx * dx + dy * dy <= rSq) {
          const tx = Math.floor(cx) + dx
          const ty = Math.floor(cy) + dy
          if (tx >= 0 && tx < mapWidth && ty >= 0 && ty < mapHeight) {
            visible.add(ty * mapWidth + tx)
          }
        }
      }
    }
  }

  for (const unit of stateUnits) {
    if (unit.owner !== playerId) continue
    const cx = (unit.x + TILE_SIZE / 2) / TILE_SIZE
    const cy = (unit.y + TILE_SIZE / 2) / TILE_SIZE
    const range = getUnitVisionRange(unit)
    if (range > 0) markCircle(cx, cy, range)
  }

  for (const b of allBuildings) {
    if (b.owner !== playerId) continue
    const cx = b.x + (b.width || 1) / 2
    const cy = b.y + (b.height || 1) / 2
    const bData = buildingData[b.type]
    const range = bData?.fireRange || Math.max(4, Math.ceil(Math.max(b.width || 1, b.height || 1) / 2) + 4)
    markCircle(cx, cy, range)
  }

  return { visible, mapWidth }
}

function isTileVisible(visData, tileX, tileY) {
  return visData.visible.has(tileY * visData.mapWidth + tileX)
}

function filterInputByFogOfWar(input, state, playerId) {
  if (!state.shadowOfWarEnabled) return input
  const vis = computeAiVisibleTiles(state, playerId)
  const filtered = { ...input, snapshot: { ...input.snapshot } }
  // Keep own units, filter enemy units by visibility
  filtered.snapshot.units = (input.snapshot.units || []).filter(u => {
    if (u.owner === playerId) return true
    const tx = u.tilePosition?.x ?? (u.position ? Math.floor(u.position.x / TILE_SIZE) : 0)
    const ty = u.tilePosition?.y ?? (u.position ? Math.floor(u.position.y / TILE_SIZE) : 0)
    return isTileVisible(vis, tx, ty)
  })
  // Keep own buildings, filter enemy buildings by visibility
  filtered.snapshot.buildings = (input.snapshot.buildings || []).filter(b => {
    if (b.owner === playerId) return true
    const tx = b.tilePosition?.x ?? b.x
    const ty = b.tilePosition?.y ?? b.y
    return isTileVisible(vis, tx, ty)
  })
  const knownIds = new Set([
    ...filtered.snapshot.units.map(entity => entity.id),
    ...filtered.snapshot.buildings.map(entity => entity.id)
  ])
  filtered.transitions = {
    ...input.transitions,
    events: (input.transitions?.events || []).filter(event => {
      const referencedIds = [event.unitId, event.buildingId, event.targetId, event.victimId].filter(Boolean)
      if (referencedIds.some(id => knownIds.has(id))) return true
      const position = event.tilePosition || event.position
      if (!position) return false
      const tx = position.space === 'world' ? Math.floor(position.x / TILE_SIZE) : position.x
      const ty = position.space === 'world' ? Math.floor(position.y / TILE_SIZE) : position.y
      return isTileVisible(vis, tx, ty)
    })
  }
  return filtered
}

function applyLlmLocks(units, unitIds, now, lockMs) {
  unitIds.forEach(id => {
    const unit = units.find(entry => entry.id === id)
    if (unit) {
      unit.llmOrderLockUntil = now + lockMs
    }
  })
}

function updatePlanCache(state, playerId, output) {
  const plan = {
    updatedAt: state.gameTime || performance.now(),
    actions: output.actions || [],
    notes: output.notes || '',
    intent: output.intent || '',
    confidence: Number.isFinite(output.confidence) ? output.confidence : null,
    recentRejects: state.llmStrategic?.memoryByPlayer?.[playerId]?.recentRejects || []
  }
  state.llmStrategic.plansByPlayer[playerId] = plan
}

function disableLlmAI(type = 'both') {
  const updates = {}
  if (type === 'strategic' || type === 'both') {
    updates.strategic = { enabled: false }
  }
  if (type === 'commentary' || type === 'both') {
    updates.commentary = { enabled: false }
  }
  updateLlmSettings(updates)
}

async function runStrategicTickForPlayer(playerId, state, settings, now, modelConfig = null) {
  if (isEffectivelyOffline()) return
  const strategicState = ensureStrategicState(state)
  const commentaryState = ensureCommentaryState(state)
  const budgetConfig = LLM_REQUEST_BUDGETS.strategic
  const factories = state.factories || []
  const enemyFactory = factories.find(factory => factory.id === playerId)
  const budget = enemyFactory?.budget ?? 0

  const viewState = {
    ...state,
    money: budget,
    humanPlayer: state.humanPlayer
  }

  const lastTickFrame = strategicState.lastSuccessfulTickFrameByPlayer[playerId] || 0
  const rawInput = exportGameTickInput(viewState, lastTickFrame, {
    playerId,
    verbosity: settings.strategic.verbosity,
    maxActionsPerTick: settings.strategic.maxActions,
    pruneTransitions: false
  })

  // Apply fog-of-war: only show entities visible to this AI player
  const input = filterInputByFogOfWar(rawInput, state, playerId)
  const incrementalContext = getStrategicContextTracker(playerId).build(input)
  input.incrementalContext = incrementalContext
  const payloadAttempts = buildStrategicRequestPayload(input, '', null)

  const previousSummary = strategicState.summariesByPlayer[playerId] || ''
  const summary = summarizeInput(input, previousSummary)
  strategicState.summariesByPlayer[playerId] = summary
  strategicState.lastSummary = summary

  const selectedModelConfig = modelConfig || getPlayerStrategicModelConfig(playerId, state, settings)
  const combinedCommentaryConfig = getCombinedCommentaryConfig(playerId, state, settings, selectedModelConfig)
  const combinedCommentaryInput = combinedCommentaryConfig
    ? buildCombinedCommentaryPayload(state, summary, commentaryState.recentComments || [])
    : null
  const providerId = selectedModelConfig.providerId
  const model = selectedModelConfig.model
  const providerSettings = getProviderSettings(providerId)
  const hasApiKey = providerSettings?.apiKey && providerSettings.apiKey.trim().length > 0

  if (!providerId || !model) {
    showNotification('LLM strategic AI needs a provider and model selected.')
    return
  }

  // Skip call if provider requires an API key and none is configured
  if (providerId !== 'ollama' && !hasApiKey) {
    return
  }

  const costMap = await fetchCostMap()
  const hasBootstrapped = Boolean(strategicState.bootstrappedByPlayer[playerId])
  const contextStats = ensureStrategicContextStats(state, playerId)
  const requestConfig = resolveStrategicRequestConfig({
    providerId,
    previousResponseId: strategicState.responseIdsByPlayer[playerId] || null,
    hasBootstrapped,
    messages: buildStrategicMessages({ input: payloadAttempts[0].compactInput, summary, commentary: combinedCommentaryInput }),
    summary,
    budget: budgetConfig,
    contextStats,
    plan: strategicState.plansByPlayer[playerId] || null
  })
  if (requestConfig.resetReason) {
    resetContextStats(contextStats, requestConfig.resetReason)
    strategicState.responseIdsByPlayer[playerId] = null
  }
  const requestPayloadAttempts = buildStrategicRequestPayload(input, requestConfig.summary, requestConfig.memory, combinedCommentaryInput)
  let selectedPayload = null
  let estimatedPromptTokens = 0

  for (const attempt of requestPayloadAttempts) {
    const attemptPromptTokens = estimateRequestPromptTokens({
      messages: attempt.messages,
      instructions: requestConfig.instructions,
      system: requestConfig.system
    })
    if (attemptPromptTokens <= budgetConfig.maxEstimatedPromptTokens) {
      selectedPayload = attempt
      estimatedPromptTokens = attemptPromptTokens
      break
    }
  }

  if (!selectedPayload) {
    const smallestAttempt = requestPayloadAttempts[requestPayloadAttempts.length - 1]
    estimatedPromptTokens = estimateRequestPromptTokens({
      messages: smallestAttempt.messages,
      instructions: requestConfig.instructions,
      system: requestConfig.system
    })
    selectedPayload = smallestAttempt
  }

  if (estimatedPromptTokens > budgetConfig.maxEstimatedPromptTokens) {
    window.logger.warn(
      `[LLM] Skipping strategic request for ${playerId}: estimated prompt tokens ${estimatedPromptTokens} exceed budget ${budgetConfig.maxEstimatedPromptTokens}`
    )
    return
  }
  // Schema for the OpenAI Responses API with strict: true.
  // Rules from https://platform.openai.com/docs/guides/structured-outputs#supported-schemas:
  //  - Use anyOf (NOT oneOf) for discriminated unions
  //  - All properties must be in required
  //  - additionalProperties: false on every object
  //  - Nullable objects use anyOf: [{type:'object',...},{type:'null'}]
  //  - Nullable scalars use type: ['string','null'] etc.

  const NULLABLE_POSITION = {
    anyOf: [
      {
        type: 'object',
        properties: {
          x: { type: 'number' },
          y: { type: 'number' },
          space: { type: 'string', enum: ['world', 'tile'] }
        },
        required: ['x', 'y', 'space'],
        additionalProperties: false
      },
      { type: 'null' }
    ]
  }

  const TILE_POSITION = {
    type: 'object',
    properties: {
      x: { type: 'number' },
      y: { type: 'number' },
      space: { type: 'string', enum: ['tile'] }
    },
    required: ['x', 'y', 'space'],
    additionalProperties: false
  }

  const POSITION = {
    type: 'object',
    properties: {
      x: { type: 'number' },
      y: { type: 'number' },
      space: { type: 'string', enum: ['world', 'tile'] }
    },
    required: ['x', 'y', 'space'],
    additionalProperties: false
  }

  const SIMPLE_GAME_TICK_SCHEMA = {
    type: 'object',
    properties: {
      protocolVersion: { type: 'string' },
      tick: { type: 'number' },
      intent: { type: 'string' },
      confidence: { type: 'number' },
      notes: { type: 'string' },
      commentary: {
        anyOf: [
          {
            type: 'object',
            properties: {
              skip: { type: 'boolean' },
              text: { type: ['string', 'null'] }
            },
            required: ['skip', 'text'],
            additionalProperties: false
          },
          { type: 'null' }
        ]
      },
      actions: {
        type: 'array',
        items: {
          anyOf: [
            {
              type: 'object',
              properties: {
                actionId: { type: 'string' },
                type: { type: 'string', enum: ['build_place'] },
                buildingType: {
                  type: 'string',
                  enum: [
                    'constructionYard', 'powerPlant', 'oreRefinery', 'vehicleFactory',
                    'vehicleWorkshop', 'radarStation', 'hospital', 'helipad', 'shipyard', 'airstrip', 'planeFactory', 'gasStation',
                    'ammunitionFactory', 'turretGunV1', 'turretGunV2', 'turretGunV3',
                    'rocketTurret', 'teslaCoil', 'artilleryTurret', 'concreteWall'
                  ]
                },
                tilePosition: TILE_POSITION,
                rallyPoint: NULLABLE_POSITION
              },
              required: ['actionId', 'type', 'buildingType', 'tilePosition', 'rallyPoint'],
              additionalProperties: false
            },
            {
              type: 'object',
              properties: {
                actionId: { type: 'string' },
                type: { type: 'string', enum: ['build_queue'] },
                unitType: {
                  type: 'string',
                  enum: [
                    'tank', 'tank_v1', 'tank-v2', 'tank-v3', 'lightTank', 'rocketTank', 'harvester',
                    'ambulance', 'tankerTruck', 'ammunitionTruck', 'recoveryTank',
                    'howitzer', 'apache', 'destroyer', 'hovercraft', 'vehicleFerry', 'aircraftCarrier',
                    'navalMineLayer', 'battleship', 'submarine', 'f22Raptor', 'f35', 'c5Galaxy', 'mineLayer', 'mineSweeper'
                  ]
                },
                count: { type: 'number' },
                factoryId: { type: ['string', 'null'] },
                rallyPoint: NULLABLE_POSITION
              },
              required: ['actionId', 'type', 'unitType', 'count', 'factoryId', 'rallyPoint'],
              additionalProperties: false
            },
            {
              type: 'object',
              properties: {
                actionId: { type: 'string' },
                type: { type: 'string', enum: ['unit_command'] },
                unitIds: { type: 'array', items: { type: 'string' } },
                command: { type: 'string', enum: ['move', 'attack', 'stop', 'hold', 'guard', 'patrol'] },
                targetPos: NULLABLE_POSITION,
                targetId: { type: ['string', 'null'] }
              },
              required: ['actionId', 'type', 'unitIds', 'command', 'targetPos', 'targetId'],
              additionalProperties: false
            },
            {
              type: 'object',
              properties: {
                actionId: { type: 'string' },
                type: { type: 'string', enum: ['set_rally'] },
                buildingId: { type: 'string' },
                rallyPoint: POSITION
              },
              required: ['actionId', 'type', 'buildingId', 'rallyPoint'],
              additionalProperties: false
            },
            {
              type: 'object',
              properties: {
                actionId: { type: 'string' },
                type: { type: 'string', enum: ['cancel'] }
              },
              required: ['actionId', 'type'],
              additionalProperties: false
            },
            {
              type: 'object',
              properties: {
                actionId: { type: 'string' },
                type: { type: 'string', enum: ['ability'] },
                unitId: { type: 'string' },
                abilityId: { type: 'string' },
                targetPos: NULLABLE_POSITION,
                targetId: { type: ['string', 'null'] }
              },
              required: ['actionId', 'type', 'unitId', 'abilityId', 'targetPos', 'targetId'],
              additionalProperties: false
            },
            {
              type: 'object',
              properties: {
                actionId: { type: 'string' },
                type: { type: 'string', enum: ['sell_building'] },
                buildingId: { type: 'string' }
              },
              required: ['actionId', 'type', 'buildingId'],
              additionalProperties: false
            },
            {
              type: 'object',
              properties: {
                actionId: { type: 'string' },
                type: { type: 'string', enum: ['repair_building'] },
                buildingId: { type: 'string' }
              },
              required: ['actionId', 'type', 'buildingId'],
              additionalProperties: false
            }
          ]
        }
      }
    },
    required: ['protocolVersion', 'tick', 'intent', 'confidence', 'notes', 'commentary', 'actions'],
    additionalProperties: false
  }

  const responseFormat = {
    type: 'json_schema',
    name: 'GameTickOutput',
    schema: SIMPLE_GAME_TICK_SCHEMA,
    strict: true
  }

  const reportModelUsage = captureModelUsage(state, playerId)
  try {
    const response = await requestLlmCompletion(providerId, {
      model,
      system: requestConfig.system,
      messages: selectedPayload.messages,
      maxTokens: budgetConfig.maxOutputTokens,
      responseFormat,
      previousResponseId: requestConfig.previousResponseId,
      instructions: requestConfig.instructions,
      requestType: 'strategic',
      promptBudget: budgetConfig,
      resetContextReason: requestConfig.resetReason
    })

    reportModelUsage(response.usage)
    applyUsageCost(providerId, model, response.usage, costMap, 'strategic')

    const parsed = parseOutput(response.text)
    if (!parsed) {
      showNotification('LLM strategic response was not valid JSON.')
      return
    }

    const prioritizedOutput = prioritizeEconomyActions(parsed, selectedPayload.compactInput)

    const result = applyGameTickOutput(state, prioritizedOutput, {
      playerId,
      money: budget,
      onMoneyChange: (nextBudget) => {
        if (enemyFactory) {
          enemyFactory.budget = nextBudget
        }
      }
    })

    if (result.rejected.length > 0) {
      window.logger.warn('[LLM] Rejected actions:', JSON.stringify(result.rejected))
    }
    if (result.accepted.length > 0) {
      window.logger.info('[LLM] Accepted actions:', result.accepted.map(a => `${a.type}:${a.actionId}`).join(', '))
      result.accepted.forEach(action => {
        const sourceAction = prioritizedOutput?.actions?.find(candidate => candidate.actionId === action.actionId)
        if (sourceAction) {
          const { actionId: _actionId, ...command } = sourceAction
          recordReplayCommand({ ...command, owner: playerId }, { source: 'llm', playerId })
        }
      })
    }

    const acceptedCommands = result.accepted.filter(action => action.type === 'unit_command')
    acceptedCommands.forEach(action => {
      applyLlmLocks(state.units || [], action.unitIds || [], now, selectedModelConfig.tickSeconds * 1000)
    })

    strategicState.memoryByPlayer[playerId] = {
      recentRejects: result.rejected.map(entry => ({ type: entry.type, reason: entry.reason }))
    }
    updatePlanCache(state, playerId, prioritizedOutput)
    if (!hasBootstrapped) {
      strategicState.bootstrappedByPlayer[playerId] = true
    }
    strategicState.lastSuccessfulTickFrameByPlayer[playerId] = state.frameCount || rawInput.tick || lastTickFrame
    pruneConsumedTransitions(state, settings)
    if (providerId === 'openai' && response.responseId) {
      strategicState.responseIdsByPlayer[playerId] = response.responseId
      recordContextProgress(contextStats, estimatedPromptTokens, response.responseId, requestConfig.resetReason)
    }

    if (prioritizedOutput.notes) {
      const llmColor = PARTY_COLORS[playerId] || '#FF0000'
      showNotification(prioritizedOutput.notes, 4000, { llmPlayerId: playerId, llmColor })
    }

    if (combinedCommentaryInput) {
      const combinedCommentary = normalizeCommentaryPayload(parsed.commentary)
      commentaryState.lastTickAt = now
      commentaryState.lastTickFrame = state.frameCount || commentaryState.lastTickFrame || 0
      if (combinedCommentary && !combinedCommentary.skip && combinedCommentary.text) {
        publishCommentaryText(state, settings, combinedCommentary.text)
      }
      pruneConsumedTransitions(state, settings)
    }
  } catch (err) {
    reportModelUsage(null)
    // Only show error messages if API key is configured
    if (!hasApiKey) {
      window.logger.warn('[LLM] Strategic AI error (no API key configured):', err.message)
      return
    }

    if (err instanceof QuotaExceededError) {
      const providerName = providerId.charAt(0).toUpperCase() + providerId.slice(1)
      showNotification(
        `${providerName} API quota exceeded. LLM Strategic AI disabled, falling back to local AI only.`,
        6000
      )
      window.logger.warn(`[LLM] ${providerName} quota exceeded:`, err.message)
    } else if (err instanceof AuthenticationError) {
      const providerName = providerId.charAt(0).toUpperCase() + providerId.slice(1)
      showNotification(
        `${providerName} authentication failed: ${err.message}. LLM Strategic AI disabled.`,
        6000
      )
      window.logger.warn(`[LLM] ${providerName} authentication error:`, err.message)
    } else if (err instanceof ApiParameterError) {
      const providerName = providerId.charAt(0).toUpperCase() + providerId.slice(1)
      showNotification(
        `${providerName} API error: ${err.message}`,
        6000
      )
      window.logger.warn(`[LLM] ${providerName} API parameter error:`, err.message)
    } else {
      throw err
    }
  }
}

async function runCommentaryTick(state, settings, _now) {
  if (isEffectivelyOffline()) return
  const commentaryState = ensureCommentaryState(state)
  const budgetConfig = LLM_REQUEST_BUDGETS.commentary
  const commentaryConfig = getCommentaryModelConfig(settings)
  const commentaryPlayerId = getCommentaryPlayerId(state)
  const providerId = commentaryConfig?.providerId
  const model = commentaryConfig?.model
  const providerSettings = getProviderSettings(providerId)
  const hasApiKey = providerSettings?.apiKey && providerSettings.apiKey.trim().length > 0

  if (!providerId || !model || !commentaryPlayerId) {
    return
  }

  if (getCombinedCommentaryConfig(commentaryPlayerId, state, settings)) {
    return
  }

  // Skip call if provider requires an API key and none is configured
  if (providerId !== 'ollama' && !hasApiKey) {
    return
  }

  const rawInput = exportGameTickInput(state, commentaryState.lastTickFrame || state.llmStrategic?.lastTickFrame || 0, {
    verbosity: 'minimal',
    playerId: commentaryPlayerId,
    pruneTransitions: false
  })
  const input = filterInputByFogOfWar(rawInput, state, commentaryPlayerId)

  // Skip commentary when nothing interesting happened
  const transitions = input.transitions?.events || []
  if (!hasInterestingCommentaryEvents(transitions)) {
    commentaryState.lastTickFrame = state.frameCount || commentaryState.lastTickFrame || 0
    pruneConsumedTransitions(state, settings)
    window.logger.info('[LLM] Commentary skipped: no interesting events')
    return
  }

  const summary = summarizeInput(input, state.llmStrategic?.lastSummary || '')
  const costMap = await fetchCostMap()
  const recentComments = commentaryState.recentComments || []
  const requestConfig = resolveCommentaryRequestConfig({
    providerId,
    previousResponseId: commentaryState.responseId || null,
    summary,
    budget: budgetConfig,
    contextStats: commentaryState.contextStats
  })
  if (requestConfig.resetReason) {
    resetContextStats(commentaryState.contextStats, requestConfig.resetReason)
    commentaryState.responseId = null
  }
  const payloadAttempts = buildCommentaryRequestPayload(
    input,
    requestConfig.summary,
    recentComments.slice(-5),
    state.humanPlayer || 'player1'
  )
  let selectedPayload = null
  let estimatedPromptTokens = 0

  for (const attempt of payloadAttempts) {
    const attemptPromptTokens = estimateRequestPromptTokens({
      messages: attempt.messages,
      system: requestConfig.system
    })
    if (attemptPromptTokens <= budgetConfig.maxEstimatedPromptTokens) {
      selectedPayload = attempt
      estimatedPromptTokens = attemptPromptTokens
      break
    }
  }

  if (!selectedPayload) {
    const smallestAttempt = payloadAttempts[payloadAttempts.length - 1]
    estimatedPromptTokens = estimateRequestPromptTokens({
      messages: smallestAttempt.messages,
      system: requestConfig.system
    })
    selectedPayload = smallestAttempt
    commentaryState.lastTickFrame = state.frameCount || commentaryState.lastTickFrame || 0
    if (estimatedPromptTokens > budgetConfig.maxEstimatedPromptTokens) {
      window.logger.warn(
        `[LLM] Skipping commentary request: estimated prompt tokens ${estimatedPromptTokens} exceed budget ${budgetConfig.maxEstimatedPromptTokens}`
      )
      return
    }
  }

  const reportModelUsage = captureModelUsage(state, commentaryPlayerId)
  try {
    const response = await requestLlmCompletion(providerId, {
      model,
      system: requestConfig.system,
      messages: selectedPayload.messages,
      maxTokens: budgetConfig.maxOutputTokens,
      temperature: 1.0,
      previousResponseId: requestConfig.previousResponseId,
      requestType: 'commentary',
      promptBudget: budgetConfig,
      resetContextReason: requestConfig.resetReason
    })

    reportModelUsage(response.usage)
    applyUsageCost(providerId, model, response.usage, costMap, 'commentary')

    const rawComment = response.text?.trim()
    if (!rawComment) return

    // Check if LLM explicitly skipped
    try {
      const parsed = JSON.parse(rawComment)
      if (parsed.skip) {
        commentaryState.lastTickFrame = state.frameCount || commentaryState.lastTickFrame || 0
        pruneConsumedTransitions(state, settings)
        window.logger.info('[LLM] Commentary self-skipped via {skip:true}')
        return
      }
    } catch {
      // Not JSON, treat as a normal comment
    }

    if (providerId === 'openai' && response.responseId) {
      commentaryState.responseId = response.responseId
      recordContextProgress(commentaryState.contextStats, estimatedPromptTokens, response.responseId, requestConfig.resetReason)
    }

    commentaryState.lastTickFrame = state.frameCount || commentaryState.lastTickFrame || 0
    pruneConsumedTransitions(state, settings)

    publishCommentaryText(state, settings, rawComment)
  } catch (err) {
    reportModelUsage(null)
    // Only show error messages if API key is configured
    if (!hasApiKey) {
      window.logger.warn('[LLM] Commentary error (no API key configured):', err.message)
      return
    }

    if (err instanceof QuotaExceededError) {
      const providerName = providerId.charAt(0).toUpperCase() + providerId.slice(1)
      showNotification(
        `${providerName} API quota exceeded. LLM Commentary disabled.`,
        6000
      )
      window.logger.warn(`[LLM] ${providerName} quota exceeded:`, err.message)
      disableLlmAI('commentary')
    } else if (err instanceof AuthenticationError) {
      const providerName = providerId.charAt(0).toUpperCase() + providerId.slice(1)
      showNotification(
        `${providerName} authentication failed: ${err.message}. LLM Commentary disabled.`,
        6000
      )
      window.logger.warn(`[LLM] ${providerName} authentication error:`, err.message)
      disableLlmAI('commentary')
    } else if (err instanceof ApiParameterError) {
      const providerName = providerId.charAt(0).toUpperCase() + providerId.slice(1)
      showNotification(
        `${providerName} API error: ${err.message}`,
        6000
      )
      window.logger.warn(`[LLM] ${providerName} API parameter error:`, err.message)
      disableLlmAI('commentary')
    } else {
      throw err
    }
  }
}

export function updateLlmStrategicAI(units, factories, _bullets, _mapGrid, state = gameState, now = performance.now()) {
  if (!isHost()) return
  const settings = getLlmSettings()
  // Separate ordinary own-party queue pilot. Model chooses one eligible category;
  // the existing user-facing production handler remains authoritative.
  if (state === gameState && getJevSettings().ownEconomyPilotEnabled === true) {
    const buttonFor = type => ordinaryOwnBuildingTypes.has(type) ? document.querySelector(`.production-button[data-building-type="${type}"]`) : null
    const canQueue = type => {
      const button = buttonFor(type)
      return Boolean(button && !button.hidden && !button.disabled && button.style.display !== 'none' &&
        !button.classList.contains('disabled') && !button.classList.contains('ready-for-placement') &&
        Number.isFinite(buildingData[type]?.cost) && state.money >= buildingData[type].cost &&
        !productionQueue.currentBuilding && !productionQueue.pausedBuilding &&
        productionQueue.buildingItems.length === 0 && productionQueue.completedBuildings.length === 0)
    }
    void tickOwnEconomyPilot({ state, units, now, canQueue, queue: type => {
      if (!canQueue(type)) return
      const button = buttonFor(type)
      const event = new CustomEvent('production-button-activate', { detail: { clientY: button.getBoundingClientRect().top + 1 } })
      markPilotActivation(event, type, getJevSettings().endpoint)
      button.dispatchEvent(event)
    } })
  }
  if (!settings.commentary.enabled && getAiPlayers(state).length === 0) return

  const strategicState = ensureStrategicState(state)
  const commentaryState = ensureCommentaryState(state)

  {
    const aiPlayers = getAiPlayers(state)
    aiPlayers.forEach(playerId => {
      const meta = strategicState.perPlayerTick[playerId] || { pending: false, lastTickAt: 0 }
      strategicState.perPlayerTick[playerId] = meta
      const modelConfig = getPlayerStrategicModelConfig(playerId, state, settings)
      const tickIntervalMs = Math.max(5, settings.strategic.pollIntervalSeconds || modelConfig.tickSeconds || settings.strategic.tickSeconds || 60) * 1000
      if (meta.pending) return
      if (meta.lastTickAt !== 0 && now - meta.lastTickAt < tickIntervalMs) return

      meta.pending = true
      meta.lastTickAt = now
      runStrategicTickForPlayer(playerId, state, settings, now, modelConfig)
        .catch(err => {
          window.logger.warn('[LLM] Strategic tick failed:', err)
        })
        .finally(() => {
          meta.pending = false
        })
    })
  }

  // Independent local commentary never enters the strategic request or action pipeline.
  const localCommentary = configuredLocalCommentary(settings)
  if (settings.commentary?.source === 'local') {
    const interval = Math.max(5, settings.commentary.pollIntervalSeconds || 60) * 1000
    if (settings.commentary.enabled && localCommentary && !commentaryState.pending &&
        now - commentaryState.lastTickAt >= interval && !isEffectivelyOffline()) {
      const summary = buildOwnEconomySummary(state, units)
      if (!summary) return
      const match = state.gameInstanceId
      const fingerprint = JSON.stringify(localCommentary)
      const summaryKey = JSON.stringify(summary)
      const receipt = localCommentaryReceipts.get(state)
      if (receipt?.match === match && receipt.fingerprint === fingerprint && receipt.summaryKey === summaryKey) return
      commentaryState.pending = true
      commentaryState.lastTickAt = now
      const reportLocalUsage = captureModelUsage(state, state.humanPlayer)
      requestOwnEconomyCommentary(localCommentary, summary, undefined, reportLocalUsage).then(text => {
        const current = getLlmSettings()
        if (current.commentary.enabled && state.gameInstanceId === match &&
            JSON.stringify(configuredLocalCommentary(current)) === fingerprint && buildOwnEconomySummary(state, [])) {
          localCommentaryReceipts.set(state, { match, fingerprint, summaryKey })
          if (text && text !== commentaryState.lastText) publishCommentaryText(state, current, text)
        }
      }).catch(() => {
        // Do not log model replies, endpoint secrets, or game snapshots.
        window.logger?.warn?.('[LLM] Local commentary unavailable; check model service and browser policy.')
      }).finally(() => { reportLocalUsage(null); commentaryState.pending = false })
    }
    return
  }
  const commentaryModelConfig = getCommentaryModelConfig(settings)
  const combinedCommentaryMode = commentaryModelConfig
    ? Boolean(getCombinedCommentaryConfig(getCommentaryPlayerId(state), state, settings, commentaryModelConfig))
    : false
  const commentaryTickIntervalMs = Math.max(5, settings.commentary.pollIntervalSeconds || commentaryModelConfig?.tickSeconds || 60) * 1000
  if (settings.commentary.enabled && commentaryModelConfig && !combinedCommentaryMode && !commentaryState.pending && now - commentaryState.lastTickAt >= commentaryTickIntervalMs) {
    commentaryState.pending = true
    commentaryState.lastTickAt = now
    runCommentaryTick(state, settings, now)
      .catch(err => {
        window.logger.warn('[LLM] Commentary tick failed:', err)
      })
      .finally(() => {
        commentaryState.pending = false
      })
  }
}

// Trigger immediate strategic tick (used when enabling the feature via UI)
export async function triggerStrategicNow(state = gameState) {
  if (!isHost()) return
  const settings = getLlmSettings()
  const strategicState = ensureStrategicState(state)

  const now = performance.now()
  const aiPlayers = getAiPlayers(state)
  try {
    await Promise.all(aiPlayers.map(playerId => {
      const modelConfig = getPlayerStrategicModelConfig(playerId, state, settings)
      const meta = strategicState.perPlayerTick[playerId] || { pending: false, lastTickAt: 0 }
      strategicState.perPlayerTick[playerId] = meta
      meta.lastTickAt = now
      meta.pending = true
      return runStrategicTickForPlayer(playerId, state, settings, now, modelConfig)
        .finally(() => {
          meta.pending = false
        })
    }))
  } catch (err) {
    window.logger.warn('[LLM] Immediate strategic tick failed:', err)
  }
}
