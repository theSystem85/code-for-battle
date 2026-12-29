// IMP-dd6a7bd77c0d42b8bf0c16342763c8e7 — synthetic neutral four-owner check.
import { buildOwnEconomySummary, requestOwnEconomyCommentaryResult, selectOrdinaryEconomyDecision } from './localEconomyModel.js'
import { discoverGatewayModels, normalizeLocalEndpoint } from './localModelEndpoint.js'
import { isEffectivelyOffline } from '../pwa/offlineState.js'

// Synthetic ordinary-only fixture. It deliberately contains no actual match,
// hidden opponent data, commands, coordinates, combat units, or game mutations.
const owners = Object.freeze(['player1', 'player2', 'player3', 'player4'])
const fixture = Object.freeze([
  { credits: 500, generated: 100, consumed: 150, buildings: ['powerPlant', 'oreRefinery'], units: ['harvester'] },
  { credits: 1200, generated: 250, consumed: 100, buildings: ['powerPlant', 'hospital'], units: ['ambulance', 'ambulance'] },
  { credits: 2900, generated: 300, consumed: 280, buildings: ['powerPlant', 'oreRefinery', 'oreRefinery'], units: ['harvester', 'harvester', 'tankerTruck'] },
  { credits: 750, generated: 200, consumed: 200, buildings: ['gasStation', 'vehicleWorkshop'], units: ['tankerTruck', 'tankerTruck', 'ambulance'] }
])

export function buildFourOwnerFixture() {
  const buildings = fixture.flatMap((entry, i) => entry.buildings.map(type => ({ owner: owners[i], type, health: 100 })))
  const units = fixture.flatMap((entry, i) => entry.units.map(type => ({ owner: owners[i], type, health: 100 })))
  return fixture.map((entry, i) => ({
    owner: owners[i],
    summary: buildOwnEconomySummary({
      gameStarted: true,
      humanPlayer: owners[i],
      money: entry.credits,
      playerPowerSupply: entry.generated - entry.consumed,
      playerTotalPowerProduction: entry.generated,
      playerPowerConsumption: entry.consumed,
      buildings
    }, units)
  }))
}

const reviewCategories = Object.freeze(['review power supply', 'review ore income', 'review service fleet', 'no change'])
const failure = () => ({ status: 'unavailable', result: null })
const fulfilled = (status, result) => ({ status, result })
const stopped = () => ({ decision: failure(), narration: failure() })

/** Explicit isolated probe only: four independently filtered contexts and
 * eight bounded gateway messages. Never invoked by an actual game tick.
 * A busy/offline model is reported individually, never silently replaced.
 */
export async function runFourOwnerModelCheck(endpoint, { signal } = {}) {
  const validated = normalizeLocalEndpoint(endpoint?.provider, endpoint?.baseUrl)
  if (validated?.provider !== 'cfb-gateway') throw new Error('Use the private CFB gateway for this synthetic check.')
  if (isEffectivelyOffline()) throw new Error('The game is offline.')
  const contexts = buildFourOwnerFixture()
  const health = await discoverGatewayModels(validated, signal)
  const jevAvailable = health.some(model => model.key === 'jev' && model.available && model.capabilities.includes('economy'))
  const pupsAvailable = health.some(model => model.key === 'pups' && model.available && model.capabilities.includes('commentary'))
  if (!jevAvailable || !pupsAvailable) {
    return { status: 'unavailable', jevAvailable, pupsAvailable, rows: contexts.map(({ owner }) => ({ owner, ...stopped() })) }
  }
  const rows = await Promise.all(contexts.map(async({ owner, summary }) => {
    const [choice, narration] = await Promise.allSettled([
      selectOrdinaryEconomyDecision(validated, 'jev', summary, reviewCategories, signal),
      requestOwnEconomyCommentaryResult({ ...validated, model: 'pups' }, summary, signal)
    ])
    return {
      owner,
      decision: choice.status === 'fulfilled' && choice.value ? fulfilled('ok', choice.value) : failure(),
      narration: narration.status === 'fulfilled' && narration.value.status !== 'invalid' ? fulfilled(narration.value.status, narration.value.text || null) : failure()
    }
  }))
  const complete = rows.every(row => row.decision.status === 'ok' && row.narration.status !== 'unavailable')
  return { status: complete ? 'complete' : 'partial', jevAvailable, pupsAvailable, rows }
}
