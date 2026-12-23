// Generic compact table primitives; row[0] is the table-local key.
function rowMap(rows) {
  return new Map(rows.map(row => [row[0], row]))
}

export function changedRows(previous, current) {
  const before = rowMap(previous)
  const after = rowMap(current)
  const created = []
  const changed = []
  const destroyed = []
  for (const row of current) {
    const old = before.get(row[0])
    if (!old) created.push(row)
    else if (JSON.stringify(old) !== JSON.stringify(row)) changed.push(row)
  }
  for (const row of previous) {
    if (!after.has(row[0])) destroyed.push(row[0])
  }
  return { created, changed, destroyed }
}

export function sameRow(a, b) {
  return JSON.stringify(a) === JSON.stringify(b)
}

