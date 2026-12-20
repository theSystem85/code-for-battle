(() => {
  const view = document.querySelector('.tech-graph__viewport')
  const canvas = view?.querySelector('.tech-graph__canvas')
  const svg = canvas?.querySelector('.tech-graph__edges')
  const data = document.querySelector('#tech-graph-data')
  if (!view || !canvas || !svg || !data) return

  let graph
  try { graph = JSON.parse(data.textContent) } catch { return }
  if (!Array.isArray(graph?.nodes) || !Array.isArray(graph?.edges)) return
  const elements = new Map(Array.from(canvas.querySelectorAll('.tech-graph__node[data-node-id]')).map(el => [el.dataset.nodeId, el]))
  const nodes = graph.nodes.filter(node => elements.has(node.id) && Number.isSafeInteger(node.rank) && node.rank >= 0)
  if (nodes.length !== elements.size || !nodes.length || new Set(nodes.map(n => n.id)).size !== nodes.length) return
  const byId = new Map(nodes.map(node => [node.id, node]))
  const edges = graph.edges.filter(edge => byId.has(edge.from) && byId.has(edge.to))
  const ranks = new Map()
  for (const node of nodes) {
    if (!ranks.has(node.rank)) ranks.set(node.rank, [])
    ranks.get(node.rank).push(node.id)
    elements.get(node.id).dataset.nodeKind = node.kind
  }
  const groups = [...ranks.entries()].sort((a, b) => a[0] - b[0]).map(([, ids]) => ids)
  const legend = document.createElement('p')
  legend.className = 'tech-graph__legend'
  for (const label of ['Requirement', 'Alternative', 'Rebuild / feedback']) {
    const key = document.createElement('span')
    key.textContent = label
    legend.append(key)
  }
  const readout = document.createElement('p')
  readout.className = 'tech-graph__readout'
  readout.id = 'tech-graph-selection'
  readout.setAttribute('aria-live', 'polite')
  view.before(legend)
  view.after(readout)
  view.tabIndex = 0
  view.setAttribute('role', 'region')
  view.setAttribute('aria-label', 'Scrollable production dependency graph')
  view.setAttribute('aria-describedby', readout.id)

  let selected
  let paths = []
  const label = id => byId.get(id)?.label || id
  function select(id) {
    selected = id
    for (const [key, element] of elements) {
      element.setAttribute('aria-pressed', String(key === id))
    }
    for (const { edge, path } of paths) {
      const connected = edge.from === id || edge.to === id
      path.classList.toggle('is-active', connected)
      path.classList.toggle('is-dim', Boolean(id) && !connected)
    }
    const node = byId.get(id)
    if (!node) {
      readout.textContent = 'Scroll to explore. Select an item to highlight its connections.'
      return
    }
    const text = edge => label(edge.from === id ? edge.to : edge.from) + (edge.label ? ' (' + edge.label + ')' : '')
    const incoming = edges.filter(edge => edge.to === id).map(text)
    const outgoing = edges.filter(edge => edge.from === id).map(text)
    readout.textContent = [node.label, node.description,
      incoming.length && 'Needs: ' + incoming.join(', '),
      outgoing.length && 'Leads to: ' + outgoing.join(', ')].filter(Boolean).join(' · ')
  }

  function draw() {
    const mobile = view.clientWidth < 640
    const width = mobile ? 118 : 156
    const height = 62
    const along = mobile ? 112 : 233
    const cross = mobile ? 134 : 78
    const margin = 16
    const max = Math.max(...groups.map(group => group.length))
    const acrossSpan = Math.max(mobile ? view.clientWidth : 285, (max - 1) * cross + (mobile ? width : height) + margin * 2)
    const mainSpan = (groups.length - 1) * along + (mobile ? height : width) + margin * 2
    const boxWidth = mobile ? acrossSpan : Math.max(view.clientWidth, mainSpan)
    const boxHeight = mobile ? mainSpan : acrossSpan
    canvas.style.width = boxWidth + 'px'
    canvas.style.height = boxHeight + 'px'
    svg.setAttribute('width', boxWidth)
    svg.setAttribute('height', boxHeight)
    svg.setAttribute('viewBox', '0 0 ' + boxWidth + ' ' + boxHeight)
    canvas.dataset.orientation = mobile ? 'vertical' : 'horizontal'
    const positions = new Map()
    groups.forEach((group, rank) => {
      group.forEach((id, i) => {
        const c = (acrossSpan - (group.length - 1) * cross - (mobile ? width : height)) / 2 + i * cross
        const a = margin + rank * along
        const x = mobile ? c : a
        const y = mobile ? a : c
        positions.set(id, [x, y])
        Object.assign(elements.get(id).style, { left: x + 'px', top: y + 'px', width: width + 'px', height: height + 'px' })
      })
    })
    const ns = 'http://www.w3.org/2000/svg'
    svg.replaceChildren()
    const defs = document.createElementNS(ns, 'defs')
    const marker = document.createElementNS(ns, 'marker')
    marker.setAttribute('id', 'tech-destination')
    marker.setAttribute('markerWidth', '6')
    marker.setAttribute('markerHeight', '6')
    marker.setAttribute('refX', '5')
    marker.setAttribute('refY', '3')
    marker.setAttribute('orient', 'auto')
    const arrow = document.createElementNS(ns, 'path')
    arrow.setAttribute('d', 'M0 0 L6 3 L0 6 Z')
    arrow.setAttribute('fill', 'context-stroke')
    marker.append(arrow)
    defs.append(marker)
    svg.append(defs)
    paths = edges.map(edge => {
      const [x, y] = positions.get(edge.from)
      const [tx, ty] = positions.get(edge.to)
      const feedback = edge.kind === 'feedback' || (mobile ? ty <= y : tx <= x)
      let d
      if (mobile && !feedback) {
        const a = x + width / 2, b = tx + width / 2, mid = (y + height + ty) / 2
        d = 'M' + a + ',' + (y + height) + ' C' + a + ',' + mid + ' ' + b + ',' + mid + ' ' + b + ',' + ty
      } else if (mobile) {
        const side = boxWidth - 8
        d = 'M' + (x + width) + ',' + (y + height / 2) + ' C' + side + ',' + (y + height / 2) + ' ' + side + ',' + (ty + height / 2) + ' ' + (tx + width) + ',' + (ty + height / 2)
      } else if (!feedback) {
        const a = y + height / 2, b = ty + height / 2, mid = (x + width + tx) / 2
        d = 'M' + (x + width) + ',' + a + ' C' + mid + ',' + a + ' ' + mid + ',' + b + ' ' + tx + ',' + b
      } else {
        const side = boxHeight - 8
        d = 'M' + (x + width / 2) + ',' + (y + height) + ' C' + (x + width / 2) + ',' + side + ' ' + (tx + width / 2) + ',' + side + ' ' + (tx + width / 2) + ',' + (ty + height)
      }
      const path = document.createElementNS(ns, 'path')
      path.setAttribute('class', 'tech-graph__edge')
      path.dataset.kind = edge.kind || 'normal'
      path.dataset.edgeFrom = edge.from
      path.dataset.edgeTo = edge.to
      path.setAttribute('d', d)
      path.setAttribute('marker-end', 'url(#tech-destination)')
      svg.append(path)
      return { edge, path }
    })
    select(selected)
  }

  for (const [id, element] of elements) {
    element.addEventListener('focus', () => select(id))
    element.addEventListener('click', () => select(id))
  }
  view.addEventListener('keydown', event => { if (event.key === 'Escape') select() })
  view.classList.add('is-connected')
  draw()
  if (canvas.dataset.orientation === 'vertical') view.scrollLeft = (view.scrollWidth - view.clientWidth) / 2
  else view.scrollTop = (view.scrollHeight - view.clientHeight) / 2
  let frame
  const observer = new ResizeObserver(() => {
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(draw)
  })
  observer.observe(view)
})()
