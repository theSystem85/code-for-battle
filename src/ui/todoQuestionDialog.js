import { ANSWER_LIMIT, requirementAnswers } from '../todo/requirements.js'

function questionControl(question, value) {
  let control
  if (question.type === 'choice') {
    control = document.createElement('select')
    control.add(new globalThis.Option('Choose an answer', ''))
    for (const option of question.options) control.add(new globalThis.Option(option, option))
  } else if (question.type === 'number') {
    control = document.createElement('input')
    control.type = 'number'
    control.min = question.min
    control.max = question.max
    control.step = 'any'
  } else {
    control = document.createElement('textarea')
    control.rows = 3
    control.maxLength = ANSWER_LIMIT
  }
  control.value = value ?? ''
  control.required = true
  return control
}

export function createTodoQuestionDialog(panel, save, feedbackFor, afterClose) {
  const dialog = document.createElement('dialog')
  dialog.className = 'todo-panel__question-dialog'
  dialog.setAttribute('aria-labelledby', 'todo-question-title')
  dialog.innerHTML = `
    <form>
      <h3 id="todo-question-title">TODO requirements</h3>
      <p data-progress></p>
      <label data-question></label>
      <p role="status"></p>
      <div class="todo-panel__quick">
        <button type="submit">Save and continue</button>
        <button type="button" data-skip>Skip</button>
        <button type="button" data-close>Close</button>
      </div>
    </form>
  `
  panel.append(dialog)
  const form = dialog.querySelector('form')
  const heading = dialog.querySelector('h3')
  const progress = dialog.querySelector('[data-progress]')
  const field = dialog.querySelector('[data-question]')
  const status = dialog.querySelector('[role="status"]')
  const submit = dialog.querySelector('[type="submit"]')
  const skip = dialog.querySelector('[data-skip]')
  const close = dialog.querySelector('[data-close]')
  let questions = []
  let index = 0
  let control
  let opener

  function showStep() {
    const step = questions[index]
    status.textContent = ''
    field.hidden = !step
    submit.hidden = !step
    skip.hidden = !step
    if (!step) {
      heading.textContent = 'Review complete'
      progress.textContent = 'Saved answers appear on each TODO. Use Mark ready to approve an item for implementation.'
      field.replaceChildren()
      close.focus()
      return
    }
    const { record, question } = step
    heading.textContent = `#${record.index} · ${record.title}`
    progress.textContent = `Question ${index + 1} of ${questions.length}`
    control = questionControl(question, requirementAnswers(record, feedbackFor(record.id))[question.id])
    field.replaceChildren(question.prompt, control)
    control.focus()
  }

  form.addEventListener('submit', async event => {
    event.preventDefault()
    const { record, question } = questions[index]
    const value = question.type === 'number' ? control.valueAsNumber : control.value.trim()
    submit.disabled = true
    skip.disabled = true
    close.disabled = true
    status.textContent = 'Saving answer…'
    try {
      await save(record, { action: 'answer', spec: record.updatedAt, question: question.id, value })
      index++
      showStep()
    } catch (error) {
      status.textContent = error.message
      control.focus()
    } finally {
      submit.disabled = false
      skip.disabled = false
      close.disabled = false
      if (index >= questions.length) close.focus()
    }
  })
  skip.addEventListener('click', () => { index++; showStep() })
  close.addEventListener('click', () => dialog.close())
  dialog.addEventListener('keydown', event => event.stopPropagation())
  dialog.addEventListener('cancel', event => { if (submit.disabled) event.preventDefault() })
  dialog.addEventListener('close', () => afterClose(opener))

  return (steps, trigger) => {
    questions = steps
    index = 0
    opener = trigger
    dialog.showModal()
    showStep()
  }
}
