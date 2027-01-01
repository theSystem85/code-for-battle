import { workflows, reservationSnapshot } from './ordinaryWorkflows.js'
import './ordinaryExplorer.css'

const parent = new Map()
for (const [id, view] of Object.entries(workflows)) {
  for (const child of view.children || []) parent.set(child, id)
}

function button(label, action, className = '') {
  const element = document.createElement('button')
  element.type = 'button'
  element.className = className
  element.textContent = label
  element.onclick = action
  return element
}

export function openExplorer(state) {
  if (document.querySelector('.ordinary-explorer')) return
  const dialog = document.createElement('dialog')
  dialog.className = 'ordinary-explorer'
  dialog.setAttribute('aria-labelledby', 'workflow-heading')
  dialog.innerHTML = `
    <header><div><small>CFBL · READ ONLY</small><h2 id="workflow-heading">State-Machine Explorer</h2></div>
      <button autofocus>Close</button></header>
    <div class="workspace">
      <nav aria-label="Ordinary workflows">
        <input type="search" placeholder="Find workflow" aria-label="Find workflow">
        <div class="tree"></div>
      </nav>
      <section>
        <div class="controls"></div>
        <div class="crumbs" aria-label="Workflow path"></div>
        <div class="viewport" tabindex="0" aria-label="Scrollable state graph"><div class="graph"></div></div>
      </section>
      <aside>
        <small>OWN RESERVATIONS · SNAPSHOT</small>
        <p role="status"></p><button>Refresh snapshot</button>
        <hr><small>INSPECTOR</small><p class="selection" aria-live="polite"></p>
        <code></code><p class="note"></p>
      </aside>
    </div>`
  const find = selector => dialog.querySelector(selector)
  find('header button').onclick = () => dialog.close()
  dialog.onclose = () => dialog.remove()
  for (const event of ['keydown', 'keyup', 'wheel', 'pointerdown', 'click']) {
    dialog.addEventListener(event, e => e.stopPropagation())
  }
  const refresh = () => {
    const data = reservationSnapshot(state)
    find('[role=status]').textContent = data
      ? `${data.total} owned · ${data.timedOut} timed out · ${data.total - data.timedOut} current state unknown`
      : 'Unavailable · local host only, outside replay and recording.'
  }
  find('aside button').onclick = refresh
  refresh()

  const history = ['blockage']
  let cursor = 0
  const current = () => history[cursor]
  const graph = find('.graph')
  const viewport = find('.viewport')
  const zoom = scale => { graph.style.zoom = Math.max(0.5, Math.min(2, scale)) }
  const back = button('← Back', () => { cursor--; render() })
  const forward = button('Forward →', () => { cursor++; render() })
  const up = button('↑ Parent', () => visit(parent.get(current())))
  find('.controls').append(back, forward, up,
    button('−', () => zoom(Number(graph.style.zoom) - 0.15)),
    button('+', () => zoom(Number(graph.style.zoom) + 0.15)),
    button('Fit', () => {
      zoom(1)
      zoom(Math.min(1, viewport.clientWidth / graph.offsetWidth, viewport.clientHeight / graph.offsetHeight))
      viewport.scrollTo(0, 0)
    }))
  function visit(id) {
    if (id === current()) return
    history.splice(++cursor, Infinity, id)
    render()
  }
  const link = id => button(workflows[id].title, () => visit(id))
  const tree = find('.tree')
  function branch(id) {
    const item = link(id)
    item.dataset.view = id
    const children = workflows[id].children
    if (!children || find('input').value.trim()) return item
    const group = document.createElement('details')
    group.open = true
    const title = document.createElement('summary')
    title.append(item)
    group.append(title, ...children.map(branch))
    return group
  }
  const roots = Object.keys(workflows).filter(id => !parent.has(id))
  function showTree() {
    const query = find('input').value.trim().toLowerCase()
    const matches = query ? Object.keys(workflows).filter(id =>
      [workflows[id].title, workflows[id].routine].join(' ').toLowerCase().includes(query)) : roots
    tree.replaceChildren(...matches.map(branch))
    if (!matches.length) tree.textContent = 'No matching workflows'
    markCurrent()
  }
  function markCurrent() {
    for (const item of tree.querySelectorAll('[data-view]')) {
      item.setAttribute('aria-current', String(item.dataset.view === current()))
      if (item.dataset.view === current()) {
        for (let group = item.closest('details'); group; group = group.parentElement.closest('details')) group.open = true
      }
    }
  }
  find('input').oninput = showTree
  function render() {
    const id = current()
    const view = workflows[id]
    markCurrent()
    back.disabled = cursor === 0
    forward.disabled = cursor === history.length - 1
    up.disabled = !parent.has(id)
    const crumbs = find('.crumbs')
    crumbs.replaceChildren(view.title)
    for (let p = parent.get(id); p; p = parent.get(p)) crumbs.prepend(link(p), ' › ')
    const selection = find('.selection')
    selection.textContent = view.gap ? 'Missing mapping' : view.edges ? 'Source-derived · existing logic active' : 'Workflow folder'
    find('code').textContent = view.routine ? 'src/planning/ordinaryBlueprintReservation.js · ' + view.routine : ''
    find('.note').textContent = view.note || view.gap || 'Select a workflow to inspect its conditions.'
    graph.replaceChildren()
    zoom(1)
    viewport.scrollTo(0, 0)
    if (view.gap) graph.append('Missing mapping · ' + view.gap)
    if (!view.edges) graph.append(...(view.children || []).map(link))
    const groups = new Map()
    for (const [from, condition, to, child] of view.edges || []) {
      if (!groups.has(from)) {
        const group = document.createElement('div')
        group.className = 'edge'
        const source = button(from, () => {
          selection.textContent = from + ' · Choose an outgoing condition to inspect its outcome.'
        })
        source.className = 'source'
        group.append(source)
        graph.append(group)
        groups.set(from, group)
      }
      const row = groups.get(from)
      const outgoing = row.querySelectorAll('.condition').length + 1
      row.firstChild.style.gridRow = '1 / span ' + outgoing
      const inspect = event => {
        graph.querySelector('[aria-pressed=true]')?.setAttribute('aria-pressed', 'false')
        event.currentTarget.setAttribute('aria-pressed', 'true')
        selection.textContent = `${from} → ${to} · ${condition}`
      }
      const drillLabel = child && to !== workflows[child].title ? to + ' › ' + workflows[child].title : to + ' ›'
      row.append(button(condition, inspect, 'condition'),
        child ? button(drillLabel, () => visit(child), 'drill') : button(to, inspect))
    }
  }
  showTree()
  render()
  document.body.append(dialog)
  dialog.showModal()
}
