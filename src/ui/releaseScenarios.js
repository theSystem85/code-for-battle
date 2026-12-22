// TODO: FEAT-d822be2e2a5d416fbb84a10dfc8a9aaa
import { scenarios, scenarioUrls } from 'virtual:dev-test-scenarios'

let scenarioLoadInProgress = false

export function scenariosForTodoIds(todoIds = []) {
  return scenarios.filter(scenario => scenario.todoIds.some(id => todoIds.includes(id)))
}

export async function fetchScenarioSave(id) {
  const scenario = scenarios.find(entry => entry.id === id)
  if (!scenario || !Object.hasOwn(scenarioUrls, id)) throw new Error('Unknown development scenario')
  const url = new URL(scenarioUrls[id], window.location.href)
  if (url.origin !== window.location.origin) throw new Error('Invalid scenario origin')
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 15000)
  let bytes
  try {
    const response = await fetch(url, { credentials: 'same-origin', cache: 'force-cache', signal: controller.signal })
    if (!response.ok) throw new Error('Scenario unavailable')
    bytes = await response.arrayBuffer()
  } finally { clearTimeout(timeout) }
  if (bytes.byteLength > 4 * 1024 * 1024) throw new Error('Scenario exceeds size limit')
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  const hash = [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('')
  if (hash !== scenario.hash) throw new Error('Scenario checksum mismatch')
  const stream = new Blob([bytes]).stream().pipeThrough(new globalThis.DecompressionStream('gzip'))
  const save = await new Response(stream).json()
  if (!save || typeof save.label !== 'string' || typeof save.state !== 'string') throw new Error('Invalid scenario save')
  return save
}

export function appendScenarioButtons(parent, todoIds, onBeforeLoad = () => {}) {
  for (const scenario of scenariosForTodoIds(todoIds)) {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'release-notes__todo-reference release-notes__scenario'
    button.textContent = `Load ${scenario.id}: ${scenario.title}`
    button.dataset.releaseScenario = scenario.id
    button.addEventListener('click', async() => {
      if (scenarioLoadInProgress) return
      if (!window.confirm(`Load the test scenario “${scenario.title}”? This replaces the active game; existing named saves are not changed.`)) return
      scenarioLoadInProgress = true
      button.disabled = true
      try {
        const save = await fetchScenarioSave(scenario.id)
        const { loadDevTestScenario } = await import('../saveGame.js')
        onBeforeLoad()
        await loadDevTestScenario(save)
      } catch (error) {
        const { showNotification } = await import('./notifications.js')
        showNotification(error?.message === 'Leave the active multiplayer session before loading a test scenario'
          ? error.message : 'Could not load test scenario. Please retry.', 3000)
      } finally { button.disabled = false; scenarioLoadInProgress = false }
    })
    parent.append(button)
  }
}
