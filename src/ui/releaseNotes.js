import { appendScenarioButtons } from './releaseScenarios.js'
import { compareVersions, createReleaseDigest, releaseHistoryEntries, RELEASE_CATEGORIES } from './releaseDigest.js'

const TODO_ENABLED = import.meta.env.DEV || (typeof __LIVE_UPDATE__ !== 'undefined' && __LIVE_UPDATE__)

const CATEGORY_LABELS = {
  features: 'New features',
  improvements: 'Improvements',
  bugfixes: 'Bugfixes'
}

export function releaseAnchor(version) {
  return `release-${String(version).replace(/[^a-zA-Z0-9_-]/g, '-')}`
}

export function releaseEntryAnchor(version, category, index) {
  return `${releaseAnchor(version)}-${category}-${index + 1}`
}

export function orderedReleaseEntries(entries = releaseHistoryEntries) {
  // Deployment history already arrives in publish order (even across rollbacks).
  return entries[0]?.commit ? [...entries] : [...entries].sort((a, b) => compareVersions(b.version, a.version))
}

function releaseIdentity(release) {
  return release.commit ? `${release.version}-${release.commit}` : release.version
}

function releaseTitle(release) {
  const name = `Version v${release.version}`
  if (!release.commit) return name
  const hash = release.commit.slice(0, 8)
  return release.previousVersion && release.previousCommit
    ? `${name} (${hash}) · from v${release.previousVersion} (${release.previousCommit.slice(0, 8)})`
    : `${name} (${hash})`
}

export function createReleaseArchive(entries = releaseHistoryEntries, onScenarioLoad) {
  const fragment = document.createDocumentFragment()
  for (const release of orderedReleaseEntries(entries)) {
    const article = document.createElement('article')
    article.id = releaseAnchor(releaseIdentity(release))
    article.className = 'release-notes__release'
    const component = createReleaseDigest({
      fromVersion: release.previousVersion || null,
      toVersion: release.version,
      historyUnavailable: release.historyUnavailable,
      description: typeof release.description === 'string' && release.description.trim() ? release.description :
        (!RELEASE_CATEGORIES.some(category => release[category]?.length) ? 'This deployment has no recorded categorized change details.' : undefined),
      todoIds: release.todoIds,
      ...Object.fromEntries(RELEASE_CATEGORIES.map(category => [category, release[category] || []]))
    }, { headingText: releaseTitle(release), onScenarioLoad })
    for (const category of release.historyUnavailable ? [] : RELEASE_CATEGORIES) {
      const list = component.root.querySelector(`ul[data-release-category="${category}"]`)
      if (!list) continue
      ;[...list.children].forEach((item, index) => {
        if (release[category]?.[index]) item.id = releaseEntryAnchor(releaseIdentity(release), category, index)
        const ids = release.todoIds?.[category]?.[index] ?? []
        for (const id of ids) {
          const reference = document.createElement(TODO_ENABLED ? 'button' : 'small')
          reference.className = 'release-notes__todo-reference'
          reference.textContent = id
          if (TODO_ENABLED) {
            reference.type = 'button'
            reference.dataset.releaseTodo = id
          }
          item.append(reference)
        }
      })
    }
    article.appendChild(component.root)
    fragment.appendChild(article)
  }
  return fragment
}

export function createReleaseIndex(entries = releaseHistoryEntries, onScenarioLoad) {
  const list = document.createElement('ol')
  list.className = 'release-notes__index-list'
  for (const release of orderedReleaseEntries(entries)) {
    const item = document.createElement('li')
    const releaseLink = document.createElement('a')
    releaseLink.href = `#${releaseAnchor(releaseIdentity(release))}`
    releaseLink.textContent = releaseTitle(release)
    item.appendChild(releaseLink)
    if (!RELEASE_CATEGORIES.some(category => release[category]?.length)) {
      const description = document.createElement('p')
      description.className = 'release-digest__description'
      description.textContent = (typeof release.description === 'string' && release.description.trim()) || 'This deployment has no recorded categorized change details.'
      item.appendChild(description)
    }
    const entryList = document.createElement('ul')
    for (const category of RELEASE_CATEGORIES) {
      for (const [index, description] of (release[category] || []).entries()) {
        const entryItem = document.createElement('li')
        const link = document.createElement('a')
        link.href = `#${releaseEntryAnchor(releaseIdentity(release), category, index)}`
        link.textContent = description
        link.dataset.category = CATEGORY_LABELS[category]
        entryItem.appendChild(link)
        appendScenarioButtons(entryItem, release.todoIds?.[category]?.[index], onScenarioLoad)
        entryList.appendChild(entryItem)
      }
    }
    if (release.historyUnavailable) {
      const message = document.createElement('p')
      message.textContent = 'Previous Dev deployment details unavailable.'
      item.appendChild(message)
    } else item.appendChild(entryList)
    list.appendChild(item)
  }
  return list
}

export function initReleaseNotes({ onVisibilityChange = () => {} } = {}) {
  const modal = document.getElementById('releaseNotesModal')
  const openButton = document.getElementById('releaseNotesBtn')
  if (!modal || !openButton || modal.dataset.bound === 'true') return
  modal.dataset.bound = 'true'
  const dialog = modal.querySelector('.release-notes__dialog')
  // FEAT-77361c9a334540aebba139bd2302efb5 — grant the backlog its own lazy release archive tab.
  if (TODO_ENABLED) {
    const tab = document.createElement('button')
    tab.type = 'button'
    tab.id = 'releaseNotesTodoTab'
    tab.textContent = 'TODO'
    tab.dataset.releaseTab = 'todo'
    tab.setAttribute('role', 'tab')
    tab.setAttribute('aria-controls', 'releaseNotesTodoPanel')
    tab.setAttribute('aria-selected', 'false')
    tab.tabIndex = -1
    modal.querySelector('[role="tablist"]').append(tab)
    const panel = document.createElement('div')
    panel.id = 'releaseNotesTodoPanel'
    panel.className = 'release-notes__panel'
    panel.dataset.releasePanel = 'todo'
    panel.setAttribute('role', 'tabpanel')
    panel.setAttribute('aria-labelledby', tab.id)
    panel.hidden = true
    dialog.append(panel)
  }
  const todoPanel = document.getElementById('releaseNotesTodoPanel')
  const tabs = [...modal.querySelectorAll('[role="tab"]')]
  const panels = [...modal.querySelectorAll('[role="tabpanel"]')]
  const indexPanel = document.getElementById('releaseNotesIndexPanel')
  const releasesPanel = document.getElementById('releaseNotesReleasesPanel')
  let returnFocus = null
  let selected = 'index'
  let todoView
  let todoModule

  async function openTodo(id) {
    if (!TODO_ENABLED || !todoPanel) return
    try {
      todoModule ??= import('./todoPanel.js')
      const { createTodoPanel } = await todoModule
      if (!todoView) {
        todoPanel.replaceChildren()
        todoView = createTodoPanel(todoPanel)
      }
      if (id) todoView.find(id)
      await todoView.refresh()
    } catch {
      todoModule = null
      todoPanel.textContent = 'Could not open TODOs. Select the TODO tab to retry.'
    }
  }

  const selectTab = (tabName, focus = false) => {
    selected = tabName
    tabs.forEach(tab => {
      const active = tab.dataset.releaseTab === tabName
      tab.setAttribute('aria-selected', String(active))
      tab.tabIndex = active ? 0 : -1
      if (active && focus) tab.focus()
    })
    panels.forEach(panel => { panel.hidden = panel.dataset.releasePanel !== tabName })
    if (tabName === 'index' && !indexPanel.firstChild) indexPanel.appendChild(createReleaseIndex(releaseHistoryEntries, close))
    if (tabName === 'releases' && !releasesPanel.firstChild) releasesPanel.appendChild(createReleaseArchive(releaseHistoryEntries, close))
    if (tabName === 'todo') void openTodo()
  }
  const close = () => {
    modal.classList.add('hidden')
    modal.setAttribute('aria-hidden', 'true')
    onVisibilityChange(false)
    returnFocus?.focus()
  }
  const open = () => {
    returnFocus = document.activeElement
    modal.classList.remove('hidden')
    modal.setAttribute('aria-hidden', 'false')
    onVisibilityChange(true)
    selectTab(selected === 'todo' ? 'todo' : 'index', true)
  }

  if (TODO_ENABLED) document.addEventListener('cfb:review-todo', event => {
    selected = 'index'
    open()
    selectTab('todo', true)
    void openTodo(event.detail)
  })
  openButton.addEventListener('click', open)
  modal.querySelector('[data-release-notes-close]').addEventListener('click', close)
  tabs.forEach((tab, index) => {
    tab.addEventListener('click', () => selectTab(tab.dataset.releaseTab))
    tab.addEventListener('keydown', event => {
      if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return
      event.preventDefault()
      selectTab(tabs[(index + (event.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length].dataset.releaseTab, true)
    })
  })
  indexPanel.addEventListener('click', event => {
    const link = event.target.closest('a[href^="#release-"]')
    if (!link) return
    event.preventDefault()
    selectTab('releases')
    const target = document.getElementById(link.hash.slice(1))
    target?.scrollIntoView({ block: 'start' })
    window.history.replaceState(null, '', link.hash)
  })
  releasesPanel.addEventListener('click', event => {
    const reference = event.target.closest('[data-release-todo]')
    if (!reference) return
    selectTab('todo', true)
    void openTodo(reference.dataset.releaseTodo)
  })
  modal.addEventListener('click', event => { if (event.target === modal) close() })
  modal.addEventListener('keydown', event => {
    event.stopPropagation()
    if (event.key === 'Escape') {
      event.preventDefault()
      close()
    }
    if (event.key !== 'Tab') return
    const focusable = [...dialog.querySelectorAll('button:not([disabled]), a[href], input:not([disabled]), textarea:not([disabled]), select:not([disabled]), summary, [tabindex="0"]')]
      .filter(element => !element.closest('[hidden]') && element.getAttribute('tabindex') !== '-1')
    const first = focusable[0]
    const last = focusable.at(-1)
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus() }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus() }
  })
}
