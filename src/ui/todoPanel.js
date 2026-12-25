// FEAT-688373f6582848aa8c1a41f88a94f29e — authenticated requirements and QA.
import { TYPES, STATUSES, VERIFICATION } from '../todo/schema.js'
import { loadTodos } from '../todo/publication.js'
import {
  VIEWS, filterTodos, todoCounts, availableToTest, isNotImplemented, loadPersistedTodoView, migrateTodoView
} from '../todo/views.js'
import { fetchTodoFeedback, writeTodoFeedback } from '../todo/feedbackClient.js'
import {
  approvedForImplementation, canApprove, hasEnoughSpecification, isStructuredQuestion, QA_NOTE_LIMIT,
  questionText, requirementAnswers, todoQuestions, unansweredQuestions
} from '../todo/requirements.js'
import { describeJob, jobDeployLabel } from '../todo/jobMetadata.js'
import { createTodoQuestionDialog } from './todoQuestionDialog.js'

const pageSize = 35
const label = value => value.toLowerCase().replaceAll('_', ' ').replace(/^./, char => char.toUpperCase())

function element(tag, text, className) {
  const node = document.createElement(tag)
  if (text) node.textContent = text
  if (className) node.className = className
  return node
}

function button(text) {
  const control = element('button', text)
  control.type = 'button'
  return control
}

// IMP-b696d61e495944ba9a4b7586a47a1932 — give the coding agent a canonical repo lookup.
function implementationPrompt(id) {
  return [
    `Implement TODO ${id} in the Code for Battle repository (theSystem85/code-for-battle).`,
    `Read AGENTS.md and run node scripts/todo.mjs get ${id} from the repository root to load the current record.`,
    'For in-game approvals, read saved answers with node scripts/todo.mjs queue.',
    'Check dependencies and linked specs, implement the remaining work, and run and reconcile the required checks.'
  ].join('\n\n')
}

function copyWithSelection(prompt, copy) {
  const selection = element('textarea', '', 'todo-panel__clipboard-selection')
  selection.value = prompt
  selection.readOnly = true
  copy.after(selection)
  try {
    selection.select()
    return document.execCommand('copy')
  } catch {
    return false
  } finally {
    selection.remove()
    copy.focus({ preventScroll: true })
  }
}

function todoActions(id) {
  const actions = element('div', '', 'todo-panel__entry-actions')
  const copy = button()
  copy.className = 'todo-panel__copy'
  copy.setAttribute('aria-label', `Copy implementation prompt for ${id}`)
  const prompt = implementationPrompt(id)
  const preview = element('span', prompt, 'todo-panel__prompt-preview')
  preview.id = `todo-prompt-${id}`
  preview.setAttribute('role', 'tooltip')
  copy.setAttribute('aria-describedby', preview.id)
  const feedback = element('span', '', 'todo-panel__copy-feedback')
  feedback.setAttribute('role', 'status')
  let holdTimer
  let feedbackTimer
  let held = false

  const positionPreview = () => {
    const bounds = copy.getBoundingClientRect()
    const panelBounds = copy.closest('.todo-panel').getBoundingClientRect()
    const panelTop = panelBounds.top + 4
    const panelBottom = panelBounds.bottom - 4
    preview.style.maxHeight = `${Math.max(0, panelBottom - panelTop)}px`
    preview.style.display = 'block'
    const height = preview.offsetHeight
    preview.style.display = ''
    const below = bounds.bottom + 4
    const above = bounds.top - height - 4
    const top = below + height <= panelBottom ? below : Math.max(panelTop, above)
    const row = actions.parentElement
    preview.style.top = `${top - row.getBoundingClientRect().top - row.clientTop}px`
  }
  copy.addEventListener('focus', positionPreview)
  copy.addEventListener('pointerenter', event => {
    if (event.pointerType !== 'mouse') return
    positionPreview()
    actions.classList.add('todo-panel__entry-actions--hovered')
  })
  copy.addEventListener('pointerleave', () => actions.classList.remove('todo-panel__entry-actions--hovered'))
  copy.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0) return
    held = false
    if (event.pointerType === 'mouse') return
    holdTimer = setTimeout(() => {
      held = true
      positionPreview()
      actions.classList.add('todo-panel__entry-actions--held')
    }, 500)
  })
  const endHold = () => {
    clearTimeout(holdTimer)
    actions.classList.remove('todo-panel__entry-actions--held')
  }
  copy.addEventListener('pointerup', endHold)
  copy.addEventListener('pointercancel', endHold)
  copy.addEventListener('contextmenu', event => event.preventDefault())
  copy.addEventListener('click', async event => {
    if (held && event.detail !== 0) return
    let copied = true
    try {
      await navigator.clipboard.writeText(prompt)
    } catch {
      copied = actions.isConnected && copyWithSelection(prompt, copy)
    }
    if (!actions.isConnected) return
    clearTimeout(feedbackTimer)
    feedback.textContent = copied ? 'Implementation prompt copied' : 'Could not copy the implementation prompt'
    feedbackTimer = setTimeout(() => { feedback.textContent = '' }, 2000)
  })
  actions.append(copy, preview, feedback)
  return actions
}

function options(select, items) {
  const previous = select.value
  select.replaceChildren(...items.map(([value, name]) => {
    const option = element('option', name)
    option.value = value
    return option
  }))
  if (items.some(([value]) => value === previous)) select.value = previous
}

function listSection(parent, heading, items = []) {
  if (!items.length) return
  const list = element('ul')
  list.append(...items.map(text => element('li', text)))
  parent.append(element('h4', heading), list)
}

function addTestPlan(parent, plan) {
  parent.append(element('h4', `Manual test plan · ${plan.minutes} min`))
  listSection(parent, 'Prerequisites', plan.prerequisites)
  listSection(parent, 'Setup', plan.setup)
  const steps = element('ol')
  for (const step of plan.steps) {
    const item = element('li')
    item.append(element('strong', `${step.id} · ${step.action}`), element('p', `Expected: ${step.expected}`))
    steps.append(item)
  }
  parent.append(steps)
  listSection(parent, 'Regression checks', plan.regressionChecks)
  if (plan.platforms.length) parent.append(element('p', `Platforms: ${plan.platforms.join(', ')}`))
  if (plan.scenario) parent.append(element('p', `Scenario: ${plan.scenario}`))
}

/** FEAT-3864dc2b77ce4d40af0c6ecce2860ff0 — render inert live agent job reports. */
function addJobSection(body, record, feedbackEntry) {
  const job = feedbackEntry?.job
  const described = describeJob(job, record)
  if (described.kind === 'none') {
    if (isNotImplemented(record)) body.append(element('p', 'No live agent job data.', 'todo-panel__job todo-panel__job--empty'))
    return
  }
  const chip = (text, tone) => element('span', text, `todo-panel__job-chip todo-panel__job-chip--${tone}`)
  const chips = element('p', '', 'todo-panel__job-chips')
  chips.append(chip(described.stateLabel, described.state ? described.state.toLowerCase().replaceAll('_', '-') : 'unknown'))
  if (job.deploy !== undefined) chips.append(chip(`Dev deploy: ${jobDeployLabel(job.deploy)}`, 'deploy'))
  if (record.verificationStatus === 'PASSED') chips.append(chip('Verified', 'verified'))
  if (described.stale) chips.append(chip('Stale', 'stale'))
  if (described.partial) chips.append(chip('Partial', 'partial'))
  const section = element('div', '', 'todo-panel__job')
  section.append(element('h4', 'Live agent job'), chips)
  const facts = [
    job.model && `Model: ${job.model}`,
    job.worktree && `Worktree: ${job.worktree}`,
    job.commit && `Commit: ${job.commit}`,
    job.tests && `Tests: ${job.tests}`,
    typeof job.openQuestions === 'number' && `Open questions: ${job.openQuestions}`
  ].filter(Boolean)
  if (facts.length) section.append(element('p', facts.join(' · '), 'todo-panel__job-facts'))
  if (job.remaining) section.append(element('p', `Remaining: ${job.remaining}`, 'todo-panel__job-remaining'))
  if (described.stale) section.append(element('p', 'The repository specification changed after this report.', 'todo-panel__job-note'))
  const reported = typeof job.at === 'string' ? `Reported ${job.at.slice(0, 16).replace('T', ' ')} UTC · ` : ''
  section.append(element('p', `${reported}Agent report only; canonical status, approvals and QA are unaffected.`, 'todo-panel__job-note'))
  body.append(section)
}

function details(record, titles, revisions, feedbackEntry) {
  const body = element('div', '', 'todo-panel__details')
  body.append(element('p', record.description, 'todo-panel__description'),
    element('p', [...(record.legacyIds ?? []), label(record.type), `${label(record.priority)} priority`, record.complexity].filter(Boolean).join(' · ')),
    element('p', record.id, 'todo-panel__canonical-id'),
    element('p', `Implementation: ${label(record.status)} · Manual verification: ${label(record.verificationStatus)}`))
  if (record.revision && record.status === 'IMPLEMENTED' && record.verificationStatus !== 'NOT_APPLICABLE') {
    const availability = revisions === null ? 'Local build · deployed availability unknown' :
      availableToTest(record, revisions) ? 'Available in this build' : 'Current revision unavailable in this build'
    body.append(element('p', `Revision ${record.revision} · ${availability}`))
  }
  if (record.blocker) body.append(element('p', `Blocked: ${record.blocker}`))
  addJobSection(body, record, feedbackEntry)
  listSection(body, 'Acceptance criteria', record.acceptanceCriteria)
  listSection(body, 'Dependencies', record.dependencies.map(id => titles.has(id) ? `${titles.get(id)} (${id})` : id))
  if (record.manualTestPlan) addTestPlan(body, record.manualTestPlan)
  listSection(body, 'Implementation notes', record.implementationNotes)
  listSection(body, 'Verification notes', record.verificationNotes)
  listSection(body, 'Verification history', record.verificationHistory.map(result =>
    `${result.at.slice(0, 10)} · Revision ${result.revision} · ${label(result.status)}${result.notes ? ` · ${result.notes}` : ''}`))
  listSection(body, 'Implementation references', record.implementationRefs)
  listSection(body, 'Related specifications', record.references)
  return body
}

function addRequirements(body, record, feedback) {
  const answers = requirementAnswers(record, feedback)
  const list = element('ul', '', 'todo-panel__questions')
  for (const question of todoQuestions(record)) {
    const row = element('li', questionText(question))
    if (question.type === 'choice') {
      const choices = element('ul')
      choices.append(...question.options.map(option => element('li', option)))
      row.append(choices)
    } else if (question.type === 'number') {
      row.append(element('p', `Range ${question.min}–${question.max}`))
    }
    if (isStructuredQuestion(question) && Object.hasOwn(answers, question.id)) {
      row.append(element('p', `Answer: ${answers[question.id]}`))
    }
    list.append(row)
  }
  if (list.childElementCount) body.append(element('h4', 'Clarification questions'), list)
}

/** FEAT-77361c9a334540aebba139bd2302efb5 — render backlog activity outside the game loop. */
export function createTodoPanel(panel, {
  load = loadTodos,
  revisions = import.meta.env.DEV ? null : __TODO_REVISIONS__,
  loadFeedback = fetchTodoFeedback,
  writeFeedback = writeTodoFeedback
} = {}) {
  let snapshot
  let inFlight
  let listPage = 0
  let titles = new Map()
  let implemented = new Set()
  let feedback = {}
  let feedbackError = ''
  let canWrite = false
  let revisionToRender = 0
  const feedbackFor = id => feedback[id]
  const readOnlyMessage = 'To save answers, approvals, or QA, enter a TODO access token in Settings → Runtime Config.'
  const isApproved = record => approvedForImplementation(record, feedbackFor(record.id), implemented)
  const expanded = new Set()
  const state = {
    view: loadPersistedTodoView() ?? 'Not implemented',
    search: '', type: '', status: '', verification: '', subsystem: '', specification: '', order: 'priority'
  }
  panel.classList.add('todo-panel')
  const overview = element('div', '', 'todo-panel__overview')
  const filters = element('div', '', 'todo-panel__filters')
  const quick = element('div', '', 'todo-panel__quick')
  const example = element('p', '', 'todo-panel__example')
  example.append('Example prompt to add a TODO', element('code', '$to-do-list Save this improvement to the backlog: Add a setting to hide the minimap.'))
  const status = element('p', '', 'todo-panel__status')
  status.setAttribute('role', 'status')
  const feedbackStatus = element('p', '', 'todo-panel__feedback-status')
  feedbackStatus.setAttribute('role', 'status')
  const listing = element('div', '', 'todo-panel__list')
  const pageNav = element('nav', '', 'todo-panel__quick')
  pageNav.setAttribute('aria-label', 'TODO pages')

  const change = (key, value) => {
    if (key === 'view') value = migrateTodoView(value)
    state[key] = value
    listPage = 0
    renderList()
  }
  function field(caption, key, items) {
    const wrapper = element('label', caption)
    const control = element(items ? 'select' : 'input')
    if (items) options(control, items)
    else control.type = 'search'
    control.addEventListener(items ? 'change' : 'input', () => change(key, control.value))
    wrapper.append(control)
    filters.append(wrapper)
    return control
  }
  const search = field('Search TODOs', 'search')
  const view = field('View', 'view', Object.keys(VIEWS).map(name => [name, name]))
  view.value = state.view
  const all = (values, show = label) => [['', 'All'], ...values.map(value => [value, show(value)])]
  field('Implementation', 'status', all(STATUSES))
  field('Verification', 'verification', all(VERIFICATION))
  field('Specification', 'specification', [['', 'All'], ['missing', 'Missing details'], ['enough', 'Enough detail'], ['approved', 'Approved for implementation']])
  const subsystem = field('Subsystem', 'subsystem', all([]))
  field('Type', 'type', all(Object.keys(TYPES)))
  field('Sort by', 'order', [['priority', 'Priority'], ['created', 'Created'], ['updated', 'Last updated'], ['index', 'Index']])

  const refreshButton = button('Refresh')
  refreshButton.addEventListener('click', () => refresh())
  const awaiting = button('Awaiting QA')
  awaiting.addEventListener('click', () => {
    view.value = 'Awaiting QA'
    change('view', view.value)
  })
  const ask = button('Answer open questions')
  ask.addEventListener('click', () => openQuestions(openSteps(), ask))
  quick.append(awaiting, refreshButton, ask)
  panel.append(example, quick, overview, filters, status, feedbackStatus, listing, pageNav)

  async function save(record, update) {
    const previous = feedbackFor(record.id)
    const result = await writeFeedback({ id: record.id, version: previous?.version ?? 0, ...update })
    feedback[record.id] = result
    revisionToRender++
  }

  function openSteps() {
    return snapshot?.records.filter(isNotImplemented)
      .sort((a, b) => a.index - b.index)
      .flatMap(record => unansweredQuestions(record, feedbackFor(record.id))
        .filter(isStructuredQuestion).map(question => ({ record, question }))) ?? []
  }

  const openQuestions = createTodoQuestionDialog(panel, save, feedbackFor, trigger => {
    const rowId = trigger.closest('[data-todo-id]')?.dataset.todoId
    renderList()
    const replacement = rowId && listing.querySelector(`[data-todo-id="${rowId}"] [data-edit-answers]`)
    if (replacement && !replacement.disabled) replacement.focus()
    else if (!ask.disabled && trigger === ask) ask.focus()
    else refreshButton.focus()
  })

  function renderFeedbackControls(body, record) {
    const current = feedbackFor(record.id)
    const status = element('p', '', 'todo-panel__feedback-status')
    status.setAttribute('role', 'status')
    if (isNotImplemented(record)) {
      addRequirements(body, record, current)
      if (current?.requirements && current.requirements.spec !== record.updatedAt) {
        body.append(element('p', 'The repository specification changed. Review these requirements again.'))
      }
      const controls = element('div', '', 'todo-panel__quick')
      const editable = todoQuestions(record).filter(isStructuredQuestion)
      if (editable.length) {
        const edit = button('Review answers')
        edit.dataset.editAnswers = ''
        edit.disabled = !canWrite
        edit.addEventListener('click', () => openQuestions(editable.map(question => ({ record, question })), edit))
        controls.append(edit)
      }
      if (canApprove(record, current, implemented)) {
        const approved = isApproved(record)
        const ready = button(approved ? 'Withdraw approval' : 'Mark ready for implementation')
        ready.disabled = !canWrite
        ready.addEventListener('click', async() => {
          ready.disabled = true
          try {
            await save(record, { action: approved ? 'withdraw' : 'approve', spec: record.updatedAt })
            renderList()
            const updated = listing.querySelector(`[data-todo-id="${record.id}"] summary`)
            ;(updated ?? refreshButton).focus()
          } catch (error) {
            status.textContent = error.message
            ready.disabled = false
          }
        })
        controls.append(ready)
      } else if (hasEnoughSpecification(record, current) &&
          record.dependencies.some(id => !implemented.has(id))) {
        body.append(element('p', 'Dependencies must be implemented before approval.'))
      }
      if (controls.childElementCount) body.append(controls, status)
      return
    }

    if (record.status !== 'IMPLEMENTED' || !record.revision ||
        !availableToTest(record, revisions) || record.verificationStatus === 'NOT_APPLICABLE') return
    const qa = current?.qa
    if (qa?.revision === record.revision) {
      body.append(element('p', `Latest in-game QA: ${label(qa.status)} · ${qa.at.slice(0, 10)}`))
    }
    const wrapper = element('label', 'Playtest notes or steps to reproduce', 'todo-panel__qa-notes')
    const notes = element('textarea')
    notes.maxLength = QA_NOTE_LIMIT
    notes.rows = 3
    notes.disabled = !canWrite
    notes.value = qa?.revision === record.revision ? qa.notes : ''
    wrapper.append(notes)
    const pass = button('Mark done')
    const fail = button('Report bug')
    pass.disabled = !canWrite
    fail.disabled = !canWrite
    const controls = element('div', '', 'todo-panel__quick')
    controls.append(pass, fail)
    body.append(wrapper, controls, status)
    async function recordResult(result) {
      if (result === 'FAILED' && !notes.value.trim()) {
        status.textContent = 'Describe what happened and how to reproduce it.'
        notes.focus()
        return
      }
      pass.disabled = fail.disabled = notes.disabled = true
      try {
        await save(record, { action: 'qa', revision: record.revision, status: result, notes: notes.value })
        renderList()
        const updated = listing.querySelector(`[data-todo-id="${record.id}"] summary`)
        ;(updated ?? awaiting).focus()
      } catch (error) {
        status.textContent = error.message
        pass.disabled = fail.disabled = notes.disabled = false
      }
    }
    pass.addEventListener('click', () => recordResult('PASSED'))
    fail.addEventListener('click', () => recordResult('FAILED'))
  }

  function renderList() {
    awaiting.setAttribute('aria-pressed', String(state.view === 'Awaiting QA'))
    if (!snapshot) return
    const records = snapshot.records.map(record => {
      const saved = feedbackFor(record.id)
      return saved?.qa && saved.qa.revision === record.revision && record.status === 'IMPLEMENTED'
        ? { ...record, verificationStatus: saved.qa.status } : record
    })
    const approved = record => isApproved(record)
    const spec = record => hasEnoughSpecification(record, feedbackFor(record.id))
    const matches = filterTodos(records, state, revisions, { approved, spec })
    overview.replaceChildren(...todoCounts(records, revisions, { approved, spec }).map(([name, count]) => element('span', `${name} ${count}`)))
    ask.disabled = !canWrite || !openSteps().length
    feedbackStatus.textContent = feedbackError || (canWrite ? '' : readOnlyMessage)
    const pages = Math.ceil(matches.length / pageSize)
    listPage = Math.max(0, Math.min(listPage, pages - 1))
    listing.replaceChildren()
    pageNav.replaceChildren()
    if (!matches.length) listing.append(element('p', 'No matching TODOs.'))
    for (const record of matches.slice(listPage * pageSize, (listPage + 1) * pageSize)) {
      const row = element('article', '', 'todo-panel__entry')
      row.dataset.todoId = record.id
      const entry = element('details')
      const summary = element('summary')
      const specLabel = isNotImplemented(record)
        ? isApproved(record) ? 'Approved for implementation' : spec(record) ? 'Enough detail' : 'Missing details'
        : label(record.verificationStatus)
      summary.append(element('strong', record.title),
        element('span', `${record.subsystem} · ${label(record.status)} · ${specLabel}`, 'todo-panel__entry-meta'))
      if (record.index) {
        summary.append(element('span', `#${record.index}`, 'todo-panel__entry-index'))
      }
      entry.append(summary)
      entry.open = expanded.has(record.id)
      const renderDetails = () => {
        if (entry.open && entry.childElementCount === 1) {
          const body = details(record, titles, revisions, feedbackFor(record.id))
          renderFeedbackControls(body, record)
          entry.append(body)
        }
      }
      renderDetails()
      entry.addEventListener('toggle', () => {
        if (!entry.isConnected) return
        if (entry.open) expanded.add(record.id)
        else expanded.delete(record.id)
        renderDetails()
      })
      row.append(todoActions(record.id), entry)
      listing.append(row)
    }
    if (pages < 2) return
    const turn = (text, target) => {
      const control = button(text)
      control.disabled = target < 0 || target >= pages
      control.addEventListener('click', () => {
        listPage = target
        renderList()
        listing.scrollIntoView({ block: 'start', behavior: 'instant' })
        listing.querySelector('summary')?.focus()
      })
      return control
    }
    pageNav.append(turn('Previous', listPage - 1), element('span', `${listPage + 1} / ${pages} · ${matches.length} TODOs`),
      turn('Next', listPage + 1))
  }

  function refresh() {
    if (inFlight) return inFlight
    refreshButton.disabled = true
    status.textContent = snapshot ? 'Checking for TODO updates…' : 'Loading TODOs…'
    const previousRender = revisionToRender
    const feedbackRequest = loadFeedback().then(result => {
      if (previousRender !== revisionToRender) return
      feedback = result.records
      canWrite = result.canWrite
      feedbackError = ''
    }).catch(error => {
      if (previousRender !== revisionToRender) return
      feedback = {}
      canWrite = false
      feedbackError = error.message
    })
    inFlight = Promise.all([load(snapshot), feedbackRequest]).then(([next]) => {
      if (next !== snapshot) {
        snapshot = next
        titles = new Map(next.records.map(record => [record.id, record.title]))
        implemented = new Set(next.records.filter(record => record.status === 'IMPLEMENTED').map(record => record.id))
        const systems = [...new Set(next.records.map(record => record.subsystem))].sort()
        options(subsystem, all(systems, name => name))
        state.subsystem = subsystem.value
      }
      status.textContent = next.records.length ? '' : 'The backlog is empty.'
      renderList()
    }).catch(() => {
      if (snapshot) renderList()
      status.textContent = snapshot ? 'Could not refresh TODOs. Showing the last loaded data.' : 'Could not load TODOs. Try Refresh.'
    }).finally(() => {
      refreshButton.disabled = false
      inFlight = null
    })
    return inFlight
  }

  function find(id) {
    search.value = id
    view.value = 'All'
    for (const select of filters.querySelectorAll('select')) {
      if (select !== view && select.options[0]?.value === '') select.value = ''
    }
    Object.assign(state, { view: 'All', search: id, status: '', verification: '', subsystem: '', type: '', specification: '' })
    expanded.add(id)
    listPage = 0
    renderList()
    panel.scrollTop = 0
  }

  return { refresh, find }
}
