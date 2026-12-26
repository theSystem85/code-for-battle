// Keep the dynamically imported entry small. Importing the cyclic main
// facade directly makes Rollup eagerly materialize its entire namespace.
import { initializeApp } from './main.js'

export async function startGame() {
  await initializeApp()
}
