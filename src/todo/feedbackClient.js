export const TODO_FEEDBACK_ENABLED = import.meta.env.DEV || (typeof __LIVE_UPDATE__ !== 'undefined' && __LIVE_UPDATE__)
const TOKEN_KEY = 'access-token'
const endpoint = '/api/todo-state'

async function tokenOperation(mode, operation) {
  const db = await new Promise((resolve, reject) => {
    const request = globalThis.indexedDB.open('code-for-battle-todo-credentials', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('credentials')
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
  try {
    return await new Promise((resolve, reject) => {
      const transaction = db.transaction('credentials', mode)
      const request = operation(transaction.objectStore('credentials'))
      transaction.oncomplete = () => resolve(request.result)
      transaction.onabort = () => reject(transaction.error)
    })
  } finally {
    db.close()
  }
}

export const readTodoToken = () => tokenOperation('readonly', store => store.get(TOKEN_KEY))
export const saveTodoToken = token => tokenOperation('readwrite', store => token
  ? store.put(token, TOKEN_KEY)
  : store.delete(TOKEN_KEY))

async function requestFeedback(token, update) {
  const response = await fetch(endpoint, {
    method: update ? 'POST' : 'GET',
    cache: 'no-store',
    credentials: 'omit',
    redirect: 'error',
    headers: {
      Authorization: `Bearer ${token}`,
      ...(update ? { 'Content-Type': 'application/json' } : {})
    },
    body: update ? JSON.stringify(update) : undefined,
    signal: globalThis.AbortSignal.timeout?.(20000)
  })
  const result = await response.json().catch(() => ({}))
  if (!response.ok || !(update ? result.feedback : result.records)) {
    throw new Error(result.error || 'Could not reach TODO storage.')
  }
  return result
}

export const verifyTodoToken = token => requestFeedback(token)

export async function fetchTodoFeedback() {
  const token = await readTodoToken()
  return token ? requestFeedback(token) : { records: {}, canWrite: false }
}

export async function writeTodoFeedback(update) {
  const token = await readTodoToken()
  if (!token) throw new Error('Enter a TODO access token in Settings → Runtime Config.')
  return (await requestFeedback(token, update)).feedback
}
