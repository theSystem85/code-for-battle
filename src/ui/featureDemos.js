// FEAT-e06bf7a335034e639f0ea5b506b49efe — only a successful Dev update enters here.
import { scenarios } from 'virtual:dev-test-scenarios'
import { ID_PATTERN } from '../todo/schema.js'
import { RELEASE_CATEGORIES } from './releaseData.js'
import { fetchScenarioSave } from './releaseScenarios.js'
import './featureDemos.css'

export function demoRows(digest, registry = scenarios) {
  return RELEASE_CATEGORIES.flatMap(category => (digest?.[category] || []).flatMap((text, index) => {
    const ids = digest.todoIds?.[category]?.[index]
    const valid = Array.isArray(ids) ? [...new Set(ids.filter(id => typeof id === 'string' && ID_PATTERN.test(id)))] : []
    if (!valid.length) return [{ text }]
    return valid.map(id => ({ text, id, scenario: registry.find(entry => entry.demo && entry.todoIds.includes(id)) }))
  }))
}

const seen = new Set()
export function claimOffer({ version, commit }, storage) {
  if (!version || !commit || commit === 'unknown') return false
  const key = 'cfb-demo:' + version + ':' + commit
  if (seen.has(key)) return false
  try {
    if (storage.getItem(key)) return false
    storage.setItem(key, '1')
  } catch { /* Per-page fallback in restricted storage contexts. */ }
  seen.add(key)
  return true
}

function button(text, click) {
  const item = document.createElement('button')
  item.type = 'button'
  item.textContent = text
  item.onclick = click
  return item
}

export function offerDemos(build, digest, state, multiplayer, setBusy) {
  const previous = document.getElementById('featureDemos')
  const identity = `${build?.version}:${build?.commit}`
  if (previous?.dataset.build === identity) return
  previous?.remove()
  const rows = demoRows(digest)
  if (!rows.length || multiplayer()) return
  let storage
  try { storage = window.localStorage } catch { /* optional */ }
  if (!claimOffer(build, storage)) return
  const panel = document.createElement('section')
  panel.id = 'featureDemos'
  panel.dataset.build = identity
  panel.setAttribute('aria-label', 'Feature demos')
  const status = document.createElement('p')
  status.setAttribute('role', 'status')
  const close = () => {
    panel.classList.remove('expanded')
    panel.replaceChildren(button('Resume demos', list), button('Dismiss', () => panel.remove()))
  }
  function list() {
    const notice = document.getElementById('liveUpdateBubble')
    if (notice?.dataset.kind === 'safe') notice.hidden = true
    panel.hidden = false
    panel.classList.add('expanded')
    const title = document.createElement('strong')
    title.textContent = 'Playtest · v' + build.version + ' · ' + build.commit
    panel.replaceChildren(title, button('Close', close), status)
    const help = document.createElement('p')
    help.textContent = 'After testing, open the TODO and choose Mark done to confirm. Requires TODO write access.'
    panel.append(help)
    for (const { text, id, scenario } of rows) {
      const row = document.createElement('article')
      row.append(text)
      if (scenario) row.append(button('Start ' + scenario.id + ' · ' + scenario.title, () => start(scenario)))
      else row.append(document.createElement('br'), 'No automated demo or fixture available.')
      if (id) row.append(button('Review TODO · ' + id, () => {
        close()
        document.dispatchEvent(new CustomEvent('cfb:review-todo', { detail: id }))
      }))
      panel.append(row)
    }
  }

  const allowed = () => panel.isConnected && !multiplayer() && state.gameStarted && !state.gameOver &&
    !state.replayMode && !state.isSpectator && !state.mapEditMode && !window.tutorialSystem?.active
  async function start(scenario) {
    if (!allowed()) {
      status.textContent = 'Return to a single-player game and close any active tutorial first.'
      return
    }
    if (!window.confirm('Checkpoint your game and temporarily replace it with ' + scenario.id + '? Exit demo restores your game.')) return
    setBusy(true)
    panel.replaceChildren('Preparing demo…')
    let saves, stop, checkpoint = false, restoring = false
    async function exit(message = 'Game restored. Review the TODO when ready.') {
      if (restoring) return
      restoring = true
      try {
        stop?.()
        stop = null
        if (checkpoint) await saves.restoreDemoCheckpoint(() => !multiplayer())
        setBusy(false)
        status.textContent = message
        list()
      } catch {
        restoring = false
        panel.hidden = false
        panel.replaceChildren('Restore unavailable. Your recovery save is protected.', button('Retry restore', () => exit()))
      }
    }
    try {
      const [save, module, guide] = await Promise.all([
        fetchScenarioSave(scenario.id), import('../saveGame.js'), import('./featureDemoGuide.js')
      ])
      saves = module
      await saves.beginDemoCheckpoint(allowed)
      checkpoint = true
      await saves.loadDevTestScenario(save, allowed)
      if (!allowed()) throw new Error('Demo interrupted')
      stop = guide.startGuide(scenario.demo, () => void exit())
      panel.hidden = true
    } catch {
      await exit('Demo unavailable. Check your game and try again.')
    }
  }
  panel.append(button('Demo new features now!', list), button('Skip', () => panel.remove()))
  document.body.append(panel)
}
