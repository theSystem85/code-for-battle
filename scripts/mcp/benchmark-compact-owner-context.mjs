import console from 'node:console'
import { fixture } from './compactOwnerFixture.mjs'
import { createOwnerContextTracker, estimateOwnerContextSize } from './cfbCompactOwnerContext.mjs'

const tracker = createOwnerContextTracker()
const first = fixture()
const next = fixture({ x: 2 })
const initial = tracker.build(first)
const delta = tracker.build(next, { sinceRevision: initial.revision })
const noChange = tracker.build(next, { sinceRevision: delta.revision })
const legacy = view => ({ economy: view.economy, production: view.production, service: view.service })
console.log(JSON.stringify({
  fixture: '32 own civilian harvesters, 4 own ore refineries, one sanitized opponent excluded',
  initialLegacy: estimateOwnerContextSize(legacy(first)),
  initialCompact: estimateOwnerContextSize(initial),
  oneMoveLegacy: estimateOwnerContextSize(legacy(next)),
  oneMoveDelta: estimateOwnerContextSize(delta),
  noChange: estimateOwnerContextSize(noChange)
}, null, 2))
