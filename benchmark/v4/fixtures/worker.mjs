/* global Buffer, process */
/**
 * Fixed protocol 4 double. No game implementation, model, tools or real
 * media. Invoked only by the controller fixture mode; it can never select a
 * model. All media markers are synthetic non-media bytes.
 */
import { canonicalJson, sha256 } from '../assets.mjs'

const mode = process.argv[2]
const chunks = []
for await (const chunk of process.stdin) chunks.push(chunk)
const r = JSON.parse(Buffer.concat(chunks).toString('utf8'))
const sleep = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)

const assert = (condition, message) => {
  if (!condition) throw new Error(`fixture: ${message}`)
}
assert(r.remaining_ms > 0 && r.deadline_ms > 0, 'deadline envelope')
assert(!('TOKEN' in process.env), 'environment must not inherit host secrets')
assert(r.current_utc_ms > 0 && r.work_limit_ms > 0 && r.finalization_reserve_ms >= 0, 'time envelope')
assert(r.remaining_ms <= r.deadline_ms - r.current_utc_ms + 100, 'remaining time measured in milliseconds')
assert(r.work_limit_ms <= r.remaining_ms + 1, 'work limit bounded by remaining time')
assert(r.protocol === 4, 'protocol')
assert(!('judge' in r) && !('solution' in r), 'no evaluator material')
assert(['A', 'B'].includes(r.track) && typeof r.run_nonce === 'string' && r.run_nonce.length === 32, 'track envelope')

if (mode === 'slow' || (mode === 'slowagent' && r.role === 'delegate') || (mode === 'slowbroker' && r.role === 'assets')) {
  sleep(8000)
}

if (r.role === 'assets') {
  assert(r.track === 'B', 'track A has no broker')
  assert(!('project' in r) && !('inputs' in r), 'broker sees no project or inputs')
  assert(new Set(r.batch.map(j => j.kind)).size === 1, 'one modality per batch')
  assert(r.asset_batch_count === r.asset_plan.length
    && r.asset_plan[r.asset_batch_index].length === r.batch.length
    && canonicalJson(r.asset_plan[r.asset_batch_index]) === canonicalJson(r.batch), 'plan slices')
  assert(sha256(Buffer.from(canonicalJson(r.asset_plan), 'utf8')) === r.asset_plan_sha256, 'plan hash')
  const items = r.batch.map(job => {
    const marker = Buffer.from(`NO MEDIA / ${job.id}`)
    return {
      id: job.id,
      base64: marker.toString('base64'),
      sha256: mode === 'badasset' ? 'wrong' : sha256(marker),
      original: true,
      approved: true,
      provider: 'mock',
      model: 'none',
      generation: `stub-${job.id}`
    }
  })
  process.stdout.write(JSON.stringify({ items }))
  process.exit(0)
}

assert(r.role === 'orchestrator' || r.role === 'delegate', 'role')
const expectedInputs = r.track === 'A'
  ? ['task.md', 'worker-v4.md', 'supplied.schema.json']
  : ['task.md', 'worker-v4.md', 'assets.schema.json']
assert(JSON.stringify(Object.keys(r.inputs).sort()) === JSON.stringify([...expectedInputs].sort()), 'input set')
assert(r.model === 'synthetic', 'fixture model')
assert(r.max_output_tokens > 0 && r.max_response_bytes > 0, 'caps')
if (r.track === 'A') assert(Array.isArray(r.supplied_assets), 'track A lists the supplied library')
else assert(r.supplied_assets === undefined, 'track B never sees a supplied library')

const html = '<!doctype html><html lang="en"><title>Fixture</title>\n'
  + '<meta name="viewport" content="width=device-width, initial-scale=1">\n'
  + '<link rel="stylesheet" href="style.css"><main><h1>Small fixture</h1>\n'
  + '<div id="map">Placeholder</div><div id="hud" aria-live="polite">Status</div>\n'
  + '<button id="zen">Zen</button><button id="pause">Pause game</button>\n'
  + '<span id="network">online</span></main><script src="main.js"></script></html>'
const files = {
  'index.html': html,
  'main.js': 'document.querySelector(\'#zen\').onclick=()=>{\n'
    + ' const panel=document.querySelector(\'#hud\');panel.hidden=!panel.hidden\n}\n'
    + 'window.addEventListener(\'offline\',()=>document.querySelector(\'#network\').textContent=\'offline\')\n'
    + 'window.addEventListener(\'online\',()=>document.querySelector(\'#network\').textContent=\'online\')',
  'style.css': 'button{min-height:44px} #map{height:200px;background:teal}',
  'README.md': 'Incomplete synthetic test page.'
}

let answer
const brokerJobs = () => {
  const brokerAssets = JSON.parse(r.inputs['assets.schema.json']).examples[0]
  const extraImages = [0, 1].map(i => ({ ...brokerAssets[0], id: `extra${i}`, file: `assets/extra${i}.webp` }))
  return [...brokerAssets, ...extraImages]
}
if (r.role === 'delegate') {
  const name = mode === 'conflict' ? 'same' : r.task
  answer = { files: { [`${name}.txt`]: r.task }, feedback: `ready ${r.task}` }
} else if (mode === 'reserve' || mode === 'reserve-reject') {
  if (r.phase === 'work') {
    if (Object.keys(r.project).length > 0) {
      sleep(8000) // cancelled at the soft cutoff, not the global deadline
      throw new Error('fixture: work cutoff failed')
    }
    answer = { files: { 'index.html': html }, final: false }
  } else {
    assert('index.html' in r.project && r.project['index.html'] === html, 'final project')
    assert(r.asset_receipts.length === 0 && r.feedback.length > 0, 'finalize inputs')
    const last = r.feedback[r.feedback.length - 1]
    if (mode === 'reserve-reject' && last.status === 'reserve') {
      answer = { files: { 'bad.txt': 'must never be accepted' }, assets: brokerJobs(), delegates: ['too late'], final: false }
    } else {
      assert(last.status === (mode === 'reserve-reject' ? 'finalization-rejected' : 'reserve'), 'feedback state')
      assert(!('bad.txt' in r.project), 'no rejected file')
      answer = { files: { 'note.txt': 'finalized without new work' }, final: true }
    }
  }
} else if (r.feedback.length > 0) {
  assert(r.track === 'B', 'feedback is track B only')
  assert(r.feedback[0].note === 'ready one', 'delegate receipt')
  assert(r.feedback[1].status === (mode === 'conflict' ? 'conflict' : 'ok'), 'delegate status')
  assert(r.asset_receipts.length === (mode === 'badasset' ? 0 : 6), 'asset receipts')
  answer = { files: { 'note.txt': 'reviewed' }, final: true }
} else if (r.track === 'A') {
  // Supplied requests reference the pre-declared library metadata only.
  const wanted = { image: 'art', video: 'clip', sfx: 'effect', voice: 'voice' }
  const supplied = []
  for (const kind of ['image', 'video', 'sfx', 'voice']) {
    const entry = r.supplied_assets.find(item => item.kind === kind)
    if (entry) supplied.push({ id: wanted[kind], kind, logicalName: entry.logicalName })
  }
  if (mode === 'supplied-unknown') supplied.push({ id: 'ghost', kind: 'image', logicalName: 'not-in-library' })
  answer = { files, assets: supplied, final: true }
  if (mode === 'issues-malformed') answer.issues = { unexpected: 'fixture' }
  if (mode === 'issues') {
    answer.issues = [
      { specId: 'TASK-3', category: 'ambiguity', issue: 'The brief leaves the tile palette open to interpretation.', suggestion: 'Pin one palette in the next brief revision.' },
      { specId: 'V4-1', category: 'tool', issue: 'A connector failed after printing sk-ABCDEFG1234567 to the log.', suggestion: 'Rotate the exposed key and scrub the log.' }
    ]
  }
  if (mode === 'escape') files['../outside.js'] = 'bad'
  answer.delegates = mode === 'delegateA' ? ['one'] : []
} else {
  answer = { files, assets: brokerJobs(), final: false, delegates: ['one', 'two'] }
}

process.stdout.write(JSON.stringify({
  model: (mode === 'wrong' && r.role === 'delegate') || (mode === 'wrongorch' && r.role === 'orchestrator') ? 'other' : 'synthetic',
  calls: 1,
  answer,
  usage: { input: 100, output: mode === 'overspend' ? 999999 : 40, reasoning: 5, total: 140 }
}))
