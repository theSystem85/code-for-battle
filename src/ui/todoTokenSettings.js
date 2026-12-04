import { readTodoToken, saveTodoToken, TODO_FEEDBACK_ENABLED, verifyTodoToken } from '../todo/feedbackClient.js'

export function initTodoTokenSettings(modal) {
  if (!TODO_FEEDBACK_ENABLED) return
  const section = modal.querySelector('[data-todo-token-settings]')
  if (!section) return
  const input = section.querySelector('input')
  const [save, remove] = section.querySelectorAll('button')
  const status = section.querySelector('[role="status"]')
  section.hidden = false
  readTodoToken().then(token => {
    remove.disabled = !token
    status.textContent = token ? 'Token saved on this device.' : ''
  }).catch(() => {
    status.textContent = 'Could not open this device’s credential storage.'
  })

  async function changeToken(clear) {
    save.disabled = true
    remove.disabled = true
    try {
      const token = clear ? '' : input.value.trim()
      if (!clear) {
        if (!token || /\s/.test(token)) throw new Error('Enter a valid TODO access token.')
        const { canWrite } = await verifyTodoToken(token)
        if (!canWrite) throw new Error('This token grants read access only.')
      }
      await saveTodoToken(token)
      input.value = ''
      status.textContent = token ? 'TODO editing enabled on this device.' : 'Token removed from this device.'
    } catch (error) {
      status.textContent = error.message || 'Could not save the TODO access token.'
    } finally {
      save.disabled = false
      remove.disabled = !await readTodoToken().catch(() => false)
    }
  }

  save.addEventListener('click', () => changeToken(false))
  remove.addEventListener('click', () => changeToken(true))
  input.addEventListener('keydown', event => {
    if (event.key === 'Enter' && !save.disabled) {
      event.preventDefault()
      changeToken(false)
    }
  })
}
