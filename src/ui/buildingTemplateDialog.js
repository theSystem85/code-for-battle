import './buildingTemplateDialog.css'
import { gameState as state } from '../gameState.js'
import { TILE_SIZE } from '../config.js'
import { getStoredItem, setStoredItem } from '../storage/indexedDbStorage.js'
import { buildingData } from '../data/buildingData.js'
import { productionQueue as queue } from '../productionQueue.js'
import { ORDINARY_CIVILIAN_BUILDING_TYPES } from '../planning/ordinaryBlueprintPolicy.js'
import { maxBuildings, readTemplates, normalizeTemplate, planTemplate } from '../planning/buildingTemplates.js'
import { mapBlueprintsToFootprints } from '../planning/blueprintPlanning.js'
import { canPlaceBuilding } from '../validation/buildingPlacement.js'
import { isReplayInteractionLocked, isReplayModeActive } from '../replaySystem.js'
import { isLocalPartyAutomationLocked, isHost } from '../network/multiplayerStore.js'
import { isRoundTransitionActive } from '../network/roundTransitionGuard.js'
import { showNotification } from './notifications.js'

const key = 'rts_building_templates_v1'

function checkPlacement({ type, x, y }, plans) {
  const planned = mapBlueprintsToFootprints(plans, state.humanPlayer)
  return canPlaceBuilding(type, x, y, state.mapGrid, state.units, [...state.buildings, ...planned], state.factories, state.humanPlayer)
}

function blocked() {
  if (state.gamePaused) return 'Resume play before queuing'
  if (state.mapEditMode || !isHost() || isLocalPartyAutomationLocked() || isReplayInteractionLocked() ||
      isReplayModeActive() || isRoundTransitionActive()) return 'Manual construction unavailable'
  if (state.buildingPlacementMode || state.chainBuildMode || state.draggedBuildingType) return 'Finish individual placement first'
}

export function openTemplates(canvas) {
  if (document.querySelector('.template-dialog')) return
  const dialog = document.createElement('dialog')
  dialog.className = 'template-dialog'
  dialog.setAttribute('aria-label', 'Building templates')
  dialog.innerHTML = `
    <div class="footprints"></div>
    <section>
      <div class="editor">
        <h2>Building templates</h2>
        <select aria-label="Saved templates"></select>
        <input aria-label="Template name" placeholder="Template name" maxlength="40">
        <p>Offsets in tiles from the map pin. X goes right, Y goes down.</p>
        <div class="rows"></div>
        <button data-add>+ Building</button>
        <button data-save>Save</button>
        <button data-delete>Delete</button>
        <button data-preview>Preview</button>
      </div>
      <p class="hint" hidden>Tap the map or use arrow keys to move. × marks a conflict.</p>
      <output aria-live="polite"></output>
      <button data-back hidden>Back</button>
      <button data-confirm hidden>Queue all</button>
      <button data-cancel>Cancel</button>
    </section>`
  document.body.append(dialog)
  const find = selector => dialog.querySelector(selector)
  const saved = find('select')
  const name = find('input')
  const rows = find('.rows')
  const output = find('output')
  const confirm = find('[data-confirm]')
  const footprints = find('.footprints')
  const templates = readTemplates(getStoredItem(key))
  const anchor = { x: 0, y: 0 }
  let draft
  let timer

  function add({ type = 'powerPlant', x = rows.childElementCount * 4, y = 0 } = {}) {
    const row = document.createElement('div')
    row.innerHTML = `<select aria-label="Building"></select>
      <label>X <input type="number" min="-64" max="64"></label>
      <label>Y <input type="number" min="-64" max="64"></label>
      <button aria-label="Remove building">×</button>`
    const select = row.querySelector('select')
    for (const id of ORDINARY_CIVILIAN_BUILDING_TYPES) {
      const data = buildingData[id]
      select.add(new window.Option(`${data.displayName} · ${data.width}×${data.height}`, id))
    }
    select.value = type
    const inputs = row.querySelectorAll('input')
    inputs[0].value = x
    inputs[1].value = y
    row.querySelector('button').onclick = () => {
      row.remove()
      summarize()
    }
    rows.append(row)
  }

  function items() {
    return Array.from(rows.children, row => {
      const [x, y] = row.querySelectorAll('input')
      return { type: row.querySelector('select').value, x: x.valueAsNumber, y: y.valueAsNumber }
    })
  }

  function summarize() {
    find('[data-add]').disabled = rows.childElementCount >= maxBuildings
    output.textContent = 'Total $' + items().reduce((sum, item) => sum + buildingData[item.type].cost, 0).toLocaleString()
  }

  function select(index) {
    saved.replaceChildren(new window.Option('New template', '-1'))
    templates.forEach((t, i) => saved.add(new window.Option(t.name, String(i))))
    saved.value = String(index)
    name.value = templates[index]?.name || ''
    rows.replaceChildren()
    for (const item of templates[index]?.items || [{}, {}]) add(item)
    find('[data-delete]').disabled = index < 0
    summarize()
  }

  function validate() {
    draft = normalizeTemplate({ name: name.value, items: items() })
    if (!draft) output.textContent = 'Enter a name and 2–16 buildings with whole offsets from −64 to 64.'
    return draft
  }

  function persist(next, index) {
    try { setStoredItem(key, JSON.stringify(next)) } catch {
      output.textContent = 'Storage unavailable. Changes were not saved.'
      return
    }
    templates.splice(0, templates.length, ...next)
    select(index)
  }

  saved.onchange = () => select(Number(saved.value))
  find('[data-add]').onclick = () => { add(); summarize() }
  rows.oninput = summarize
  find('[data-save]').onclick = () => {
    if (!validate()) return
    const index = Number(saved.value)
    if (templates.some((t, i) => i !== index && t.name.toLowerCase() === draft.name.toLowerCase())) {
      output.textContent = 'Choose a unique name.'
      return
    }
    const next = [...templates]
    const slot = index < 0 ? next.length : index
    next[slot] = draft
    persist(next, slot)
  }
  find('[data-delete]').onclick = () => {
    if (window.confirm('Delete this saved template?')) persist(templates.filter((_, i) => i !== Number(saved.value)), -1)
  }

  function refresh() {
    const rect = canvas.getBoundingClientRect()
    const plan = planTemplate(draft, anchor, state, queue, checkPlacement,
      type => document.querySelector('.production-button[data-building-type="' + type + '"]'))
    const error = blocked() || plan.error
    confirm.disabled = Boolean(error)
    const message = draft.name + ' · $' + plan.cost.toLocaleString() + ' · ' + (error || 'Ready')
    if (output.textContent !== message) output.textContent = message
    plan.entries.forEach(({ bp, error }, i) => {
      const el = footprints.children[i]
      const data = buildingData[bp.type]
      el.classList.toggle('invalid', Boolean(error))
      const label = (error ? '× ' : '') + data.displayName
      if (el.textContent !== label) el.textContent = label
      el.style.left = rect.left + bp.x * TILE_SIZE - state.scrollOffset.x + 'px'
      el.style.top = rect.top + bp.y * TILE_SIZE - state.scrollOffset.y + 'px'
      el.style.width = data.width * TILE_SIZE + 'px'
      el.style.height = data.height * TILE_SIZE + 'px'
    })
    return error ? null : plan
  }

  function pin(x, y) {
    const rect = canvas.getBoundingClientRect()
    if (x < rect.left || y < rect.top || x >= rect.right || y >= rect.bottom) return
    anchor.x = Math.floor((x - rect.left + state.scrollOffset.x) / TILE_SIZE)
    anchor.y = Math.floor((y - rect.top + state.scrollOffset.y) / TILE_SIZE)
    refresh()
  }

  function preview(active) {
    clearInterval(timer)
    dialog.classList.toggle('placing', active)
    find('.editor').hidden = active
    for (const el of dialog.querySelectorAll('.hint, [data-back], [data-confirm]')) el.hidden = !active
    footprints.replaceChildren()
    if (!active) return summarize()
    draft.items.forEach(() => footprints.append(document.createElement('span')))
    const rect = canvas.getBoundingClientRect()
    pin(rect.left + rect.width / 2, rect.top + rect.height / 2)
    timer = setInterval(refresh, 400)
    find('[data-back]').focus()
  }

  find('[data-preview]').onclick = () => { if (validate()) preview(true) }
  find('[data-back]').onclick = () => preview(false)
  find('[data-cancel]').onclick = () => dialog.close()
  dialog.onclick = e => { if (e.target === dialog && !confirm.hidden) pin(e.clientX, e.clientY) }
  dialog.onkeydown = e => {
    e.stopPropagation()
    if (confirm.hidden || !['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return
    e.preventDefault()
    anchor.x += Number(e.key === 'ArrowRight') - Number(e.key === 'ArrowLeft')
    anchor.y += Number(e.key === 'ArrowDown') - Number(e.key === 'ArrowUp')
    refresh()
  }
  confirm.onclick = () => {
    const plan = refresh()
    if (!plan) return
    state.blueprints ??= []
    for (const { bp, button } of plan.entries) {
      state.blueprints.push(bp)
      queue.addItem(bp.type, button, true, bp)
    }
    dialog.close()
    showNotification(plan.entries.length + ' buildings queued')
  }
  dialog.onclose = () => { clearInterval(timer); dialog.remove() }
  select(templates.length ? 0 : -1)
  dialog.showModal()
}
