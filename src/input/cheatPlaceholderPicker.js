// FEAT-b673fb5d0044424a8b42902bd9cdb979 — cheat template buttons and placeholder picker.
import {
  CHEAT_TEMPLATES,
  commandContext,
  filterPlaceholderOptions,
  findPlaceholders,
  getPlaceholderOptions,
  isAcceptableFreeEntry,
  placeholderListNeedsSearch
} from './cheatPlaceholders.js'

let current = null

export function isCheatPlaceholderPickerOpen() {
  return Boolean(current?.root?.isConnected)
}

export function closeCheatPlaceholderPicker({ restoreFocus = true } = {}) {
  if (!current) return
  const { input, controller, root } = current
  current = null
  controller.abort()
  root.remove()
  if (restoreFocus && input?.isConnected) input.focus()
}

export function renderCheatTemplateList(list, onInsert) {
  list.replaceChildren()
  for (const entry of CHEAT_TEMPLATES) {
    const item = document.createElement('li')
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'cheat-template'
    button.dataset.template = entry.template
    button.textContent = entry.template
    button.addEventListener('click', () => onInsert(entry.template))
    const description = document.createElement('span')
    description.className = 'cheat-template__desc'
    description.textContent = entry.description
    item.append(button, description)
    list.append(item)
  }
}

export function renderCheatInputMirror(mirror, value) {
  const source = String(value ?? '')
  const placeholders = findPlaceholders(source)
  const fragment = document.createDocumentFragment()
  let cursor = 0
  placeholders.forEach((placeholder, index) => {
    if (placeholder.start > cursor) {
      fragment.append(document.createTextNode(source.slice(cursor, placeholder.start)))
    }
    const token = document.createElement('span')
    token.className = 'cheat-token'
    token.dataset.placeholderIndex = String(index)
    token.textContent = placeholder.raw
    fragment.append(token)
    cursor = placeholder.end
  })
  if (cursor < source.length) fragment.append(document.createTextNode(source.slice(cursor)))
  mirror.replaceChildren(fragment)
}

export function tokenFromPoint(mirror, clientX, clientY) {
  if (!mirror) return null
  const tokens = mirror.querySelectorAll('.cheat-token')
  for (const token of tokens) {
    const rect = token.getBoundingClientRect()
    if (clientX >= rect.left && clientX <= rect.right && clientY >= rect.top && clientY <= rect.bottom) {
      return token
    }
  }
  return null
}

function viewportBox() {
  const viewport = window.visualViewport
  return {
    left: viewport?.offsetLeft ?? 0,
    top: viewport?.offsetTop ?? 0,
    width: viewport?.width ?? window.innerWidth,
    height: viewport?.height ?? window.innerHeight
  }
}

function placePicker(root, anchor) {
  const margin = 4
  const view = viewportBox()
  const anchorRect = anchor.getBoundingClientRect()
  const width = Math.min(280, Math.max(160, view.width - margin * 2))
  root.style.width = `${width}px`
  let left = anchorRect.left
  if (left + width > view.left + view.width - margin) left = view.left + view.width - margin - width
  if (left < view.left + margin) left = view.left + margin
  root.style.left = `${left}px`
  root.style.top = `${anchorRect.bottom + margin}px`
  const placed = root.getBoundingClientRect()
  if (placed.bottom > view.top + view.height - margin) {
    const above = anchorRect.top - margin - placed.height
    root.style.top = `${Math.max(view.top + margin, above)}px`
  }
}

function revealOption(list, option) {
  if (!option) return
  const top = option.offsetTop
  const bottom = top + option.offsetHeight
  if (top < list.scrollTop) list.scrollTop = top
  else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight
}

export function openCheatPlaceholderPicker({ input, mirror, index, anchor, onReplace, onTab }) {
  closeCheatPlaceholderPicker({ restoreFocus: false })
  const placeholders = findPlaceholders(input.value)
  const placeholder = placeholders[index]
  if (!placeholder) return null

  const context = commandContext(input.value, placeholder)
  const spec = getPlaceholderOptions(placeholder.name, context)
  const controller = new AbortController()
  const { signal } = controller
  const root = document.createElement('div')
  root.className = 'cheat-picker'
  root.setAttribute('role', 'dialog')
  root.setAttribute('aria-label', `Choose ${placeholder.name}`)

  const needsSearch = placeholderListNeedsSearch(spec.options)
  let query = ''
  let activeIndex = 0
  let visible = spec.options.slice()

  const search = document.createElement('input')
  search.type = 'text'
  search.className = 'cheat-picker__search'
  search.setAttribute('aria-label', 'Filter values')
  search.autocomplete = 'off'
  search.spellcheck = false
  search.autocapitalize = 'off'
  search.placeholder = 'Filter'
  if (needsSearch) root.append(search)

  const free = document.createElement('form')
  free.className = 'cheat-picker__free'
  const freeInput = document.createElement('input')
  freeInput.type = 'text'
  freeInput.setAttribute('aria-label', 'Custom value')
  freeInput.autocomplete = 'off'
  freeInput.spellcheck = false
  freeInput.autocapitalize = 'off'
  freeInput.placeholder = 'Custom'
  const freeButton = document.createElement('button')
  freeButton.type = 'submit'
  freeButton.textContent = 'Use'
  if (spec.allowFreeEntry) {
    free.append(freeInput, freeButton)
    root.append(free)
  }

  const list = document.createElement('div')
  list.className = 'cheat-picker__list'
  list.setAttribute('role', 'listbox')
  list.setAttribute('aria-label', placeholder.name)
  root.append(list)

  const state = { input, mirror, controller, root, index, anchor }
  current = state

  const paint = () => {
    visible = filterPlaceholderOptions(spec.options, query)
    if (activeIndex >= visible.length) activeIndex = 0
    list.replaceChildren()
    if (!visible.length) {
      const empty = document.createElement('div')
      empty.className = 'cheat-picker__empty'
      empty.textContent = 'No matches'
      list.append(empty)
      return
    }
    visible.forEach((option, optionIndex) => {
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'cheat-picker__option'
      button.dataset.value = option.value
      button.textContent = option.label
      button.setAttribute('role', 'option')
      button.setAttribute('aria-selected', optionIndex === activeIndex ? 'true' : 'false')
      if (optionIndex === activeIndex) button.classList.add('is-active')
      button.addEventListener('click', () => onReplace(index, option.value))
      list.append(button)
    })
    revealOption(list, list.querySelector('.is-active'))
  }

  const move = delta => {
    if (!visible.length) return
    activeIndex = (activeIndex + delta + visible.length) % visible.length
    paint()
  }

  const confirmActive = () => {
    const chosen = visible[activeIndex]
    if (chosen) onReplace(index, chosen.value)
  }

  search.addEventListener('input', () => {
    query = search.value
    activeIndex = 0
    paint()
  }, { signal })

  free.addEventListener('submit', event => {
    event.preventDefault()
    if (!isAcceptableFreeEntry(spec.kind, freeInput.value)) {
      freeInput.setAttribute('aria-invalid', 'true')
      return
    }
    freeInput.removeAttribute('aria-invalid')
    onReplace(index, freeInput.value.trim())
  }, { signal })

  root.addEventListener('keydown', event => {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      move(1)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      move(-1)
    } else if (event.key === 'Enter' && event.target !== freeButton && event.target !== freeInput) {
      event.preventDefault()
      confirmActive()
    } else if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      closeCheatPlaceholderPicker()
    } else if (event.key === 'Tab') {
      event.preventDefault()
      onTab?.(index)
    }
  }, { signal })

  document.addEventListener('pointerdown', event => {
    if (!current || current.root !== root) return
    if (root.contains(event.target)) return
    if (tokenFromPoint(mirror, event.clientX, event.clientY)) return
    closeCheatPlaceholderPicker()
  }, { capture: true, signal })

  const reposition = () => {
    if (anchor.isConnected) placePicker(root, anchor)
  }
  window.addEventListener('resize', reposition, { signal })
  window.visualViewport?.addEventListener('resize', reposition, { signal })
  window.visualViewport?.addEventListener('scroll', reposition, { signal })
  document.querySelector('.cheat-dialog__body')?.addEventListener('scroll', reposition, { signal })

  document.body.append(root)
  paint()
  placePicker(root, anchor)
  if (needsSearch) search.focus()
  else root.tabIndex = -1
  if (!needsSearch) root.focus()
  return state
}
