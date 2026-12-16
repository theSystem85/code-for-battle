// BUG-c6ebf897db664e56b9905f5f3ea9df9c — cover setup and teardown as well as timed frames.
let activeRuns = 0
let refreshAudio

export function onBenchmarkMuteChange(listener) {
  refreshAudio = listener
}

export function benchmarkBlocksTutorial() {
  return activeRuns > 0
}

export function suspendTutorialForBenchmark() {
  globalThis.window?.tutorialSystem?.stop?.()
  activeRuns++
  if (activeRuns === 1) refreshAudio?.()
  return () => {
    activeRuns--
    if (!activeRuns) refreshAudio?.()
  }
}
