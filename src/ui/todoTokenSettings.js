import { readTodoToken, saveTodoToken, TODO_FEEDBACK_ENABLED, verifyTodoToken } from '../todo/feedbackClient.js'

export function initTodoTokenSettings(modal) {
  if (!TODO_FEEDBACK_ENABLED) return
  const section = modal.querySelector('[data-todo-token-settings]')
  if (!section) return
  const input = section.querySelector('input')
  const save = section.querySelector('[data-todo-token-save]')
  const remove = section.querySelector('[data-todo-token-remove]')
  const reveal = section.querySelector('[data-todo-token-reveal]')
  const status = section.querySelector('[role="status"]')
  let savedToken = ''
  let busy = true
  const updateButtons = () => {
    save.disabled = busy || !input.value.trim() || input.value.trim() === savedToken
    remove.disabled = busy || !savedToken
  }
  section.hidden = false
  input.disabled = true
  readTodoToken().then(token => {
    savedToken = token || ''
    input.value = savedToken
    status.textContent = savedToken ? 'Token saved on this device.' : ''
    input.disabled = false
    busy = false
    updateButtons()
  }).catch(() => {
    status.textContent = 'Could not open this device’s credential storage.'
  })

  async function changeToken(clear) {
    busy = true
    updateButtons()
    input.disabled = true
    try {
      const token = clear ? '' : input.value.trim()
      if (!clear) {
        if (!token || /\s/.test(token)) throw new Error('Enter a valid TODO access token.')
        const { canWrite } = await verifyTodoToken(token)
        if (!canWrite) throw new Error('This token grants read access only.')
      }
      await saveTodoToken(token)
      savedToken = token
      input.value = token
      status.textContent = token ? 'TODO editing enabled on this device.' : 'Token removed from this device.'
    } catch (error) {
      status.textContent = error.message || 'Could not save the TODO access token.'
    } finally {
      input.disabled = false
      busy = false
      updateButtons()
    }
  }

  save.addEventListener('click', () => changeToken(false))
  remove.addEventListener('click', () => changeToken(true))
  input.addEventListener('input', updateButtons)
  reveal.addEventListener('click', () => {
    const show = input.type === 'password'
    input.type = show ? 'text' : 'password'
    reveal.textContent = show ? 'Hide' : 'Show'
    reveal.setAttribute('aria-label', `${show ? 'Hide' : 'Show'} TODO access token`)
    reveal.setAttribute('aria-pressed', String(show))
  })
  input.addEventListener('keydown', event => {
    if (event.key === 'Enter' && !save.disabled) {
      event.preventDefault()
      changeToken(false)
    }
  })
}
