import { PRIORITIES } from './schema.js'
import { hasEnoughSpecification } from './requirements.js'

const awaitingVerification = record => record.status === 'IMPLEMENTED' &&
  ['NOT_TESTED', 'RETEST_REQUIRED'].includes(record.verificationStatus)
export const availableToTest = (record, revisions) => revisions === null || revisions[record.id] === record.revision

// IMP-2d44ee74421c4c9dbf9faa2127c5b528 — still to do: anything except finished or cancelled work.
// In progress, partially implemented, blocked, ready and needs clarification stay visible.
export const isNotImplemented = record => !['IMPLEMENTED', 'CANCELLED'].includes(record.status)

export const TODO_PANEL_VIEW_STORAGE_KEY = 'cfb-todo-panel-view'

export const migrateTodoView = view => {
  if (view === 'Outstanding') return 'Not implemented'
  return view in VIEWS ? view : 'Not implemented'
}

export function loadPersistedTodoView(storage = globalThis.sessionStorage) {
  try {
    const raw = storage?.getItem(TODO_PANEL_VIEW_STORAGE_KEY)
    if (!raw) return null
    const migrated = migrateTodoView(raw)
    if (migrated !== raw) storage.setItem(TODO_PANEL_VIEW_STORAGE_KEY, migrated)
    return migrated
  } catch {
    return null
  }
}

export const VIEWS = {
  'Open & QA': record => isNotImplemented(record) ||
    awaitingVerification(record) || record.verificationStatus === 'FAILED',
  'Not implemented': isNotImplemented,
  Ready: record => record.status === 'READY',
  'Needs clarification': record => record.status === 'NEEDS_CLARIFICATION',
  'Awaiting QA': (record, revisions) => awaitingVerification(record) && availableToTest(record, revisions),
  'Failed QA': record => record.verificationStatus === 'FAILED',
  'Retest required': record => record.verificationStatus === 'RETEST_REQUIRED',
  Completed: record => record.status === 'IMPLEMENTED' && ['PASSED', 'NOT_APPLICABLE'].includes(record.verificationStatus),
  All: () => true
}

export function todoCounts(records, revisions, { approved = VIEWS.Ready, spec = hasEnoughSpecification } = {}) {
  return [
    ['Not implemented', records.filter(VIEWS['Not implemented']).length],
    ['Ready', records.filter(approved).length],
    ['Needs clarification', records.filter(record => isNotImplemented(record) && !spec(record)).length],
    ['In progress', records.filter(record => record.status === 'IN_PROGRESS').length],
    ['Awaiting QA', records.filter(record => VIEWS['Awaiting QA'](record, revisions)).length],
    ['Failed QA', records.filter(VIEWS['Failed QA']).length],
    ['Retest required', records.filter(VIEWS['Retest required']).length]
  ]
}

export function filterTodos(records, { view, search, type, status, verification, subsystem, specification, order }, revisions,
  { approved = VIEWS.Ready, spec = hasEnoughSpecification } = {}) {
  const resolvedView = migrateTodoView(view)
  const predicate = resolvedView === 'Ready' ? approved : resolvedView === 'Needs clarification'
    ? record => isNotImplemented(record) && !spec(record) : VIEWS[resolvedView]
  const index = /^#?(\d+)$/.exec(search.trim())
  const matchIndex = index && records.some(record => record.index === Number(index[1]))
  const terms = search.trim().toLowerCase().split(/\s+/).filter(Boolean)
  return records.filter(record => {
    if (!predicate(record, revisions) || type && record.type !== type || status && record.status !== status ||
        verification && record.verificationStatus !== verification || subsystem && record.subsystem !== subsystem) return false
    if (specification && !isNotImplemented(record)) return false
    if (specification === 'approved' && !approved(record) ||
      specification === 'missing' && spec(record) ||
      specification === 'enough' && !spec(record)) return false
    if (matchIndex) return record.index === Number(index[1])
    if (!terms.length) return true
    const searchable = [record.id, record.title, record.description, record.subsystem, ...record.acceptanceCriteria,
      ...record.questions, ...(record.legacyIds ?? []), ...(record.tags ?? [])].join(' ').toLowerCase()
    return terms.every(term => searchable.includes(term))
  }).sort((a, b) => (order === 'index' ? a.index - b.index : order === 'created' ? b.createdAt.localeCompare(a.createdAt) :
    order === 'updated' ? b.updatedAt.localeCompare(a.updatedAt) :
      PRIORITIES.indexOf(a.priority) - PRIORITIES.indexOf(b.priority)) || a.id.localeCompare(b.id))
}
