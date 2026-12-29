import { gameState } from '../gameState.js'
import { selectedUnits } from '../inputHandler.js'
import { focusCameraOnUnit } from './tutorialSystem/helpers.js'
import { TutorialSystem } from './tutorialSystem.js'
import { createTutorialUI } from './tutorialSystem/ui.js'

// A temporary practice sequence. No onboarding progression or skip automation.
let standalone
export function startGuide({ steps, hints, focusUnit }, exit) {
  let tutorial = window.tutorialSystem || standalone
  if (!tutorial) {
    tutorial = standalone = new TutorialSystem(true)
    createTutorialUI(tutorial)
  }
  if (tutorial.active || tutorial.isInviteSession) throw new Error('Tutorial unavailable')
  const subject = gameState.units.find(unit => unit.id === focusUnit)
  if (!subject) throw new Error('Missing fixture subject')
  const practice = steps.map((id, index) => {
    const step = tutorial.steps.find(item => item.id === id)
    if (!step?.completion) throw new Error('Missing tutorial step')
    const completion = id === 'select-single'
      ? ctx => step.completion(ctx) && selectedUnits.includes(subject)
      : step.completion
    return { ...step, completion, interactive: true, hint: hints[index] }
  })
  const { settings, progress, position, stepIndex, steps: original, transient, skipButton } = tutorial
  const sidebar = document.getElementById('sidebar')
  const wasInert = sidebar?.inert
  const label = skipButton.textContent
  const stop = () => {
    tutorial.stop()
    if (sidebar) sidebar.inert = wasInert
    Object.assign(tutorial.card.style, position)
    Object.assign(tutorial, { settings, progress, position, stepIndex, steps: original, transient, exitDemo: null })
    skipButton.textContent = label
    tutorial.overlay.classList.remove('feature-demo')
  }
  Object.assign(tutorial, {
    transient: true, steps: practice, exitDemo: exit, stepIndex: 0,
    settings: { ...settings, showTutorial: true, speechEnabled: false },
    progress: { completed: false, stepIndex: 0 }
  })
  try {
    if (sidebar) sidebar.inert = true
    if (window.innerWidth < 850) focusCameraOnUnit(subject)
    skipButton.textContent = 'Exit demo'
    tutorial.overlay.classList.add('feature-demo')
    tutorial.start({ manual: true })
    if (!tutorial.active) throw new Error('Tutorial blocked')
    return stop
  } catch (error) {
    stop()
    throw error
  }
}
