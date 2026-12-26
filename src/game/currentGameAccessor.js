// A narrow lazy-import boundary avoids eagerly constructing the cyclic
// orchestrator module's full namespace during production bundle evaluation.
import { getCurrentGame as readCurrentGame } from './gameOrchestrator.js'

export function getCurrentGame() {
  return readCurrentGame()
}
