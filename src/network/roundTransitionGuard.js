// A transient local UI gate, independent of the networking module graph.
let active = false
export const isRoundTransitionActive = () => active
export function setRoundTransitionActive(value) {
  active = value === true
}
