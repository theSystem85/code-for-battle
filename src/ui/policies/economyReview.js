import { draftProvider, requestDraft, reviewIssue } from '../../automation/economyDraft.js'
import { recognitionType, openRecognition, abortRecognition, stopCurrentRecognition } from '../../voice/recognition.js'
import { h } from './policyDom.js'

export function createEconomyReview() {
  const panel = h('dialog', { class: 'economy-review', 'aria-label': 'Economy draft' })
  const button = text => h('button', { type: 'button', class: 'policy-btn', text })
  const enabled = h('input', { type: 'checkbox' })
  const mic = button('Start microphone')
  const send = button('Send for draft')
  const close = button('Discard and close')
  const copy = button('Copy validated draft')
  copy.disabled = true
  const transcript = h('textarea', { rows: 2, maxlength: 500, placeholder: 'Keep four harvesters in total' })
  const review = h('textarea', { rows: 12, maxlength: 600, spellcheck: 'false' })
  const status = h('p', { role: 'status' })
  const disclosure = h('p')
  const output = h('label', { hidden: true }, 'Editable CFBL · review only', review)
  panel.append(h('h3', { text: 'My economy · draft assistant' }),
    h('p', { text: 'Ask for one total of 1–20 harvesters, ambulances or tanker trucks. Per-refinery ratios are unavailable. Use a fixed total instead.' }),
    h('label', {}, 'English request', transcript),
    h('p', { text: 'Starting the microphone requests permission. Your browser speech service may process audio. You can also type.' }),
    h('label', {}, enabled, ' Enable dictation for this draft '), mic, disclosure, send, status, output, copy,
    h('p', { text: 'Nothing is inserted, saved or activated. Copy reviewed text manually into the editor to use it.' }), close)

  let session
  let pending
  let provider
  function refresh() {
    enabled.disabled = !recognitionType() || Boolean(pending)
    mic.disabled = enabled.disabled || !enabled.checked
    mic.textContent = session ? 'Stop microphone' : 'Start microphone'
    mic.setAttribute('aria-pressed', String(Boolean(session)))
    send.disabled = !provider || !transcript.value.trim() || Boolean(session || pending)
    transcript.readOnly = Boolean(session || pending)
  }
  function stop(message) {
    abortRecognition(session)
    session = null
    status.textContent = message
    refresh()
  }
  function resetOutput() {
    review.value = ''
    copy.disabled = true
    output.hidden = true
    status.textContent = ''
    refresh()
  }
  function interrupt() {
    if (session) stop('Microphone stopped. You can type instead.')
  }
  function visibility() {
    if (document.hidden) interrupt()
  }
  enabled.onchange = () => {
    if (!enabled.checked) interrupt()
    refresh()
  }
  mic.onclick = () => {
    if (session) return interrupt()
    try {
      const current = openRecognition(recognitionType(), false, interrupt)
      session = current
      refresh()
      status.textContent = 'Waiting for microphone permission…'
      current.onstart = () => { if (session === current) status.textContent = 'Listening in English…' }
      current.onerror = () => { if (session === current) stop('Speech unavailable. Check microphone permission or type instead.') }
      current.onend = () => { if (session === current) stop('No speech received. Try again or type.') }
      current.onresult = event => {
        if (session !== current) return
        const result = event.results[event.resultIndex]
        if (!result?.isFinal) return
        const text = result[0].transcript.trim()
        if (!text || text.length > 500) return stop('Try a short request or type instead.')
        transcript.value = text
        resetOutput()
        stop('Check the transcript before sending.')
      }
      current.start()
    } catch { stop('Could not start speech recognition. Type instead.') }
  }
  transcript.oninput = resetOutput
  function validate(source) {
    const issue = reviewIssue(source)
    status.textContent = issue || 'Valid draft. Review the vehicle and total.'
    copy.disabled = Boolean(issue)
    return !issue
  }
  review.oninput = () => validate(review.value)
  copy.onclick = async() => {
    if (output.hidden || !validate(review.value)) return
    try {
      await navigator.clipboard.writeText(review.value)
      status.textContent = 'Validated draft copied. Paste it manually in the editor.'
    } catch {
      review.focus()
      review.select()
      status.textContent = 'Clipboard unavailable. Draft selected for manual copy.'
    }
  }
  send.onclick = async() => {
    if (send.disabled) return
    const text = transcript.value.trim()
    resetOutput()
    if (/\b(per|each|every|ratio)\b|\//i.test(text)) {
      status.textContent = 'Ratios are unsupported. Please specify one fixed total.'
      return
    }
    const request = new AbortController()
    pending = request
    refresh()
    status.textContent = 'Requesting draft…'
    const timeout = setTimeout(() => request.abort(), 30000)
    try {
      const source = await requestDraft(provider, text, request.signal)
      if (pending !== request) return
      if (!source) {
        status.textContent = 'Unsupported response. Ask for one vehicle type and a fixed total.'
        return
      }
      if (!validate(source)) return
      review.value = source
      output.hidden = false
    } catch {
      if (pending === request) status.textContent = 'Draft request failed. Check your model and connection or retry.'
    } finally {
      clearTimeout(timeout)
      if (pending === request) { pending = null; refresh() }
    }
  }
  function dismiss() {
    interrupt()
    pending?.abort()
    pending = null
    window.removeEventListener('blur', interrupt)
    window.removeEventListener('pagehide', interrupt)
    document.removeEventListener('visibilitychange', visibility)
    panel.close()
    panel.remove()
    enabled.checked = false
    transcript.value = ''
    resetOutput()
  }
  close.onclick = dismiss
  panel.oncancel = dismiss
  function open() {
    // Never stack a duplicate dialog (e.g. repeated explicit entry clicks).
    if (panel.open) return
    stopCurrentRecognition()
    provider = draftProvider()
    disclosure.textContent = provider
      ? `Send shares your transcript with Ollama at ${provider.baseUrl} (${provider.model}).`
      : 'Choose an automation editor mapping model in LLM settings and check your Ollama endpoint to send.'
    if (!recognitionType()) status.textContent = 'Speech unavailable in this browser. Type your request.'
    refresh()
    window.addEventListener('blur', interrupt)
    window.addEventListener('pagehide', interrupt)
    document.addEventListener('visibilitychange', visibility)
    document.body.append(panel)
    panel.showModal()
  }
  const launch = button('Economy draft')
  launch.onclick = open
  return { launch, dismiss, isOpen: () => panel.open }
}
