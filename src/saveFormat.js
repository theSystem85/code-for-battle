import { checkDimension } from './saveValidation.js'

export const COMPACT_SAVE_FORMAT = 'CFB2'
export const COMPACT_SAVE_VERSION = 2
export const SAVE_EXPORT_FORMAT_STORAGE_KEY = 'rts_save_export_format'

const MAP_KEYS = new Set(['mapTileState', 'mapGridTypes', 'orePositions'])

export function encodeCompactSave(saveObject) {
  const state = parseState(saveObject?.state)
  const lines = [COMPACT_SAVE_FORMAT, `M|${cell(saveObject?.label || 'Unnamed')}|${cell(Number.isFinite(saveObject?.time) ? saveObject.time : Date.now())}`]

  const gameState = state.gameState || {}
  appendObjectTable(lines, 'gameState', [gameState])

  for (const [name, value] of Object.entries(state)) {
    if (name === 'gameState' || MAP_KEYS.has(name)) continue
    if (Array.isArray(value)) appendEntityTables(lines, name, value)
    else appendObjectTable(lines, name, [value])
  }

  if (Array.isArray(state.mapTileState) && state.mapTileState.length > 0) appendMap(lines, state.mapTileState)
  return lines.join('\n')
}

// Worker-less browsers keep automatic saves, but spread the map/palette work
// over tasks. Manual export retains the synchronous API and identical format.
export async function encodeCompactSaveCooperatively(saveObject, {
  yieldTask = () => new Promise(resolve => setTimeout(resolve, 0)),
  clock = () => performance.now(), budgetMs = 2
} = {}) {
  const state = parseState(saveObject?.state)
  const lines = [COMPACT_SAVE_FORMAT, `M|${cell(saveObject?.label || 'Unnamed')}|${cell(Number.isFinite(saveObject?.time) ? saveObject.time : Date.now())}`]
  appendObjectTable(lines, 'gameState', [state.gameState || {}])
  for (const [name, value] of Object.entries(state)) {
    if (name === 'gameState' || MAP_KEYS.has(name)) continue
    if (Array.isArray(value)) appendEntityTables(lines, name, value)
    else appendObjectTable(lines, name, [value])
    await yieldTask()
  }
  const rows = state.mapTileState
  if (Array.isArray(rows) && rows.length) {
    const width = rows.reduce((maximum, row) => Math.max(maximum, row?.length || 0), 0)
    const palette = [], indexes = new Map(), runs = []
    let start = clock(), work = 0
    for (let y = 0; y < rows.length; y++) for (let x = 0; x < width; x++) {
      const tile = rows[y]?.[x] || { type: 'land', ore: false, seedCrystal: false }
      const signature = JSON.stringify(tile)
      let index = indexes.get(signature)
      if (index === undefined) { index = palette.length; indexes.set(signature, index); palette.push(tile) }
      if (runs.at(-1)?.[0] === index) runs.at(-1)[1]++
      else runs.push([index, 1])
      if (++work % 64 === 0 && clock() - start >= budgetMs) { await yieldTask(); start = clock() }
    }
    // Palette rows use exactly the same column order and cell encoding as the
    // synchronous format. Avoid one large palette map/flatMap in the fallback.
    const columns = new Set()
    for (let i = 0; i < palette.length; i++) {
      for (const key of Object.keys(palette[i])) columns.add(key)
      if (i % 64 === 0 && clock() - start >= budgetMs) { await yieldTask(); start = clock() }
    }
    const keys = [...columns]
    lines.push(`S|${escapeText('@mapPalette')}|${keys.map(escapeText).join('|')}`)
    for (let i = 0; i < palette.length; i++) {
      lines.push(`R|${keys.map(key => cell(palette[i][key])).join('|')}`)
      if (i % 64 === 0 && clock() - start >= budgetMs) { await yieldTask(); start = clock() }
    }
    lines.push(`G|${width}|${rows.length}|${runs.map(([index, count]) => `${index}*${count}`).join(',')}`)
  }
  return lines.join('\n')
}

export function decodeSaveObject(saveObject) {
  if (typeof saveObject === 'string' && saveObject.startsWith(`${COMPACT_SAVE_FORMAT}\n`)) return decodeCfb(saveObject)
  if (typeof saveObject === 'string') return decodeSaveObject(JSON.parse(saveObject))
  if (isVersionOneCompactSave(saveObject)) return decodeVersionOne(saveObject)
  return { ...saveObject, state: typeof saveObject?.state === 'string' ? saveObject.state : JSON.stringify(saveObject?.state || {}) }
}

export function isCompactSave(value) {
  return (typeof value === 'string' && value.startsWith(`${COMPACT_SAVE_FORMAT}\n`)) || isVersionOneCompactSave(value)
}

export function getCompactSaveMetadata(text) {
  if (!isCompactSave(text)) return null
  if (isVersionOneCompactSave(text)) return { label: text.label, time: text.time }
  const meta = text.split('\n', 2)[1]?.split('|') || []
  return { label: uncell(meta[1]), time: uncell(meta[2]) }
}

// Read only the scalar fields needed by save-list previews. Neither the map,
// unrelated entity tables nor packed values are decoded/expanded here.
export function readCompactSaveOverview(text) {
  const overview = { gameState: {}, owners: [], hasBuildings: false }
  let table = ''
  let columns = []
  let offset = text.indexOf('\n', text.indexOf('\n') + 1) + 1
  while (offset > 0 && offset < text.length) {
    const newline = text.indexOf('\n', offset)
    const end = newline < 0 ? text.length : newline
    if (text.startsWith('S|', offset)) {
      const header = text.slice(offset, end).split('|')
      table = unescapeText(header[1])
      columns = table === 'gameState' || table.startsWith('buildings:') ? header.slice(2).map(unescapeText) : []
      if (table.startsWith('buildings:')) overview.hasBuildings = true
    } else if (text.startsWith('R|', offset) && columns.length) {
      const row = text.slice(offset, end).split('|')
      if (row.length !== columns.length + 1) throw new Error('Invalid save overview row')
      if (table === 'gameState') {
        for (const key of ['humanPlayer', 'playerCount', 'money', 'gameTime', 'simulationTime']) {
          const index = columns.indexOf(key)
          if (index >= 0) overview.gameState[key] = uncell(row[index + 1])
        }
      } else {
        const ownerIndex = columns.indexOf('owner')
        if (ownerIndex >= 0) overview.owners.push(uncell(row[ownerIndex + 1]))
      }
    }
    offset = newline < 0 ? 0 : newline + 1
  }
  return overview
}

export function describeCompactSave(text) {
  return { bytes: new Blob([text]).size, characters: text.length, lines: text.split('\n').length }
}

function appendEntityTables(lines, name, values) {
  if (values.length === 0) {
    lines.push(`S|${escapeText(`${name}:_`)}|@index`)
    return
  }
  const groups = new Map()
  values.forEach((value, index) => {
    const discriminator = value && typeof value === 'object' && !Array.isArray(value)
      ? String(value.type || value.unitType || value.kind || '_')
      : '_'
    if (!groups.has(discriminator)) groups.set(discriminator, [])
    groups.get(discriminator).push({ value, index })
  })
  for (const [kind, rows] of groups) appendObjectTable(lines, `${name}:${kind}`, rows.map(row => row.value), rows.map(row => row.index))
}

function appendObjectTable(lines, name, rows, indexes = null) {
  const objects = rows.map(value => value && typeof value === 'object' && !Array.isArray(value) ? value : { value })
  const columns = [...new Set(objects.flatMap(object => Object.keys(object)))]
  if (indexes) columns.unshift('@index')
  lines.push(`S|${escapeText(name)}|${columns.map(escapeText).join('|')}`)
  objects.forEach((object, rowIndex) => {
    const values = columns.map(column => column === '@index' ? cell(indexes[rowIndex]) : cell(object[column]))
    lines.push(`R|${values.join('|')}`)
  })
}

function appendMap(lines, rows) {
  const width = rows.reduce((maximum, row) => Math.max(maximum, row?.length || 0), 0)
  const palette = []
  const indexes = new Map()
  const runs = []
  for (let y = 0; y < rows.length; y++) {
    for (let x = 0; x < width; x++) {
      const tile = rows[y]?.[x] || { type: 'land', ore: false, seedCrystal: false }
      const signature = JSON.stringify(tile)
      let paletteIndex = indexes.get(signature)
      if (paletteIndex === undefined) {
        paletteIndex = palette.length
        indexes.set(signature, paletteIndex)
        palette.push(tile)
      }
      if (runs.at(-1)?.[0] === paletteIndex) runs.at(-1)[1]++
      else runs.push([paletteIndex, 1])
    }
  }
  appendObjectTable(lines, '@mapPalette', palette)
  lines.push(`G|${width}|${rows.length}|${runs.map(([index, count]) => `${index}*${count}`).join(',')}`)
}

function decodeCfb(text) {
  const lines = text.split('\n')
  const meta = lines[1]?.split('|') || []
  if (meta[0] !== 'M' || meta.length !== 3) throw new Error('Invalid compact header')
  const state = Object.create(null)
  const entityRows = new Map()
  let table = null
  let mapPalette = null

  for (let index = 2; index < lines.length; index++) {
    const parts = lines[index].split('|')
    if (parts[0] === 'S') {
      table = { name: unescapeText(parts[1]), columns: parts.slice(2).map(unescapeText), rows: [] }
      if (table.name === '@mapPalette') mapPalette = table.rows
      else if (table.name.includes(':')) {
        const baseName = table.name.slice(0, table.name.indexOf(':'))
        if (!entityRows.has(baseName)) entityRows.set(baseName, [])
      }
      continue
    }
    if (parts[0] === 'R' && table) {
      if (parts.length !== table.columns.length + 1) throw new Error('Invalid row')
      const object = Object.create(null)
      table.columns.forEach((column, columnIndex) => {
        const value = uncell(parts[columnIndex + 1])
        if (value !== undefined) object[column] = value
      })
      table.rows.push(object)
      storeDecodedRow(state, entityRows, table.name, object)
      continue
    }
    if (parts[0] === 'G' && !state.mapTileState && parts.length === 4) restoreMap(state, mapPalette || [], parts)
    else if (lines[index]) throw new Error('Invalid compact record')
  }

  for (const [name, rows] of entityRows) state[name] = rows.sort((a, b) => a.index - b.index).map(row => row.value)
  return { label: uncell(meta[1]) || 'Unnamed', time: uncell(meta[2]), state: JSON.stringify(state) }
}

function storeDecodedRow(state, entityRows, name, object) {
  if (name === '@mapPalette') return
  if (name.includes(':')) {
    const baseName = name.slice(0, name.indexOf(':'))
    const index = object['@index'] ?? Number.MAX_SAFE_INTEGER
    delete object['@index']
    if (!entityRows.has(baseName)) entityRows.set(baseName, [])
    entityRows.get(baseName).push({ index, value: unwrapValue(object) })
  } else {
    state[name] = unwrapValue(object)
  }
}

function unwrapValue(object) {
  return Object.keys(object).length === 1 && Object.hasOwn(object, 'value') ? object.value : object
}

function restoreMap(state, palette, parts) {
  const runs = []
  let start = 0
  while (start <= parts[3].length) {
    const comma = parts[3].indexOf(',', start)
    const run = parts[3].slice(start, comma === -1 ? undefined : comma)
    if (runs.length >= 1024 * 1024 || !/^\d+\*\d+$/.test(run)) throw new Error('Invalid map run')
    runs.push(run.split('*').map(Number))
    if (comma === -1) break
    start = comma + 1
  }
  expandMap(state, palette, Number(parts[1]), Number(parts[2]), runs)
}

function expandMap(state, palette, width, height, runs) {
  checkDimension(width)
  checkDimension(height)
  if (!Array.isArray(palette) || !Array.isArray(runs) || runs.length > width * height) throw new Error('Invalid map')
  let remaining = width * height
  let budget = 64 * 1024 * 1024
  const sizes = new Map()
  for (const run of runs) {
    if (!Array.isArray(run) || run.length !== 2) throw new Error('Invalid map run')
    const [index, count] = run
    if (!Number.isInteger(index) || !palette[index] || !Number.isInteger(count) || count < 1 || count > remaining) {
      throw new Error('Invalid map run')
    }
    remaining -= count
    if (!sizes.has(index)) sizes.set(index, JSON.stringify(palette[index]).length)
    budget -= sizes.get(index) * count
    if (budget < 0) throw new RangeError('Excessive tile expansion')
  }
  if (remaining) throw new Error('Incomplete map')
  const flat = []
  for (const [index, count] of runs) {
    for (let i = 0; i < count; i++) flat.push(cloneValue(palette[index]))
  }
  state.mapTileState = Array.from({ length: height }, (_unused, y) => flat.slice(y * width, (y + 1) * width))
  state.mapGridTypes = state.mapTileState.map(row => row.map(tile => tile.type || 'land'))
  state.orePositions = []
  state.mapTileState.forEach((row, y) => row.forEach((tile, x) => { if (tile.ore) state.orePositions.push({ x, y }) }))
}

function cell(value) {
  if (value === undefined) return ''
  if (value === null) return '~'
  if (value === true) return '!'
  if (value === false) return '?'
  if (typeof value === 'number') return String(value)
  if (typeof value === 'string') return `'${escapeText(value)}`
  return `:${escapeText(pack(value))}`
}

function uncell(value = '') {
  if (value === '') return undefined
  if (value === '~') return null
  if (value === '!') return true
  if (value === '?') return false
  if (value[0] === "'") return unescapeText(value.slice(1))
  if (value[0] === ':') return unpack(unescapeText(value.slice(1))).value
  const number = Number(value)
  return Number.isNaN(number) ? unescapeText(value) : number
}

function escapeText(value) {
  return encodeURIComponent(String(value)).replaceAll('%20', '+')
}

function unescapeText(value = '') {
  return decodeURIComponent(value.replaceAll('+', '%20'))
}

function parseState(state) {
  if (typeof state === 'string') return JSON.parse(state)
  return state && typeof state === 'object' ? state : {}
}

function isVersionOneCompactSave(value) {
  return value?.format === 'code-for-battle-save' && value?.state && typeof value.state === 'object'
}

function decodeVersionOne(saveObject) {
  const state = { ...(saveObject.state || {}) }
  if (state.map) {
    const { palette, width, height, runs } = state.map
    expandMap(state, palette, width, height, runs)
    delete state.map
  }
  return { label: saveObject.label, time: saveObject.time, state: JSON.stringify(state) }
}

function cloneValue(value) {
  return JSON.parse(JSON.stringify(value))
}

function pack(value) {
  if (value === undefined) return 'u'
  if (value === null) return 'n'
  if (value === true) return 't'
  if (value === false) return 'f'
  if (typeof value === 'number') return `d${value};`
  if (typeof value === 'string') return `s${value.length}:${value}`
  if (Array.isArray(value)) return `a${value.length}:${value.map(item => frame(pack(item))).join('')}`
  const entries = Object.entries(value)
  return `o${entries.length}:${entries.map(([key, item]) => `${frame(key)}${frame(pack(item))}`).join('')}`
}

function frame(value) {
  return `${value.length}:${value}`
}

function unpack(source, depth = 0) {
  if (depth > 128) throw new RangeError('Excessive nesting')
  const result = unpackValue(source, depth)
  if (result.offset !== source.length) throw new Error('Invalid packed length')
  return result
}

function unpackValue(source, depth) {
  let offset = 0
  const type = source[offset++]
  if (type === 'u') return { value: undefined, offset }
  if (type === 'n') return { value: null, offset }
  if (type === 't') return { value: true, offset }
  if (type === 'f') return { value: false, offset }
  if (type === 'd') {
    const end = source.indexOf(';', offset)
    return { value: Number(source.slice(offset, end)), offset: end + 1 }
  }
  if (type === 's') {
    const length = readLength(source, offset)
    const start = length.offset
    return { value: source.slice(start, start + length.value), offset: start + length.value }
  }
  if (type !== 'a' && type !== 'o') throw new Error('Invalid packed value')
  const count = readLength(source, offset)
  offset = count.offset
  if (type === 'a') {
    const value = []
    for (let index = 0; index < count.value; index++) {
      const framed = readFrame(source, offset)
      value.push(unpack(framed.value, depth + 1).value)
      offset = framed.offset
    }
    return { value, offset }
  }
  const value = Object.create(null)
  for (let index = 0; index < count.value; index++) {
    const key = readFrame(source, offset)
    const item = readFrame(source, key.offset)
    value[key.value] = unpack(item.value, depth + 1).value
    offset = item.offset
  }
  return { value, offset }
}

function readLength(source, offset) {
  const end = source.indexOf(':', offset)
  const value = Number(source.slice(offset, end))
  if (end <= offset || !Number.isInteger(value) || value < 0 || value > source.length - end - 1) throw new Error('Invalid length')
  return { value, offset: end + 1 }
}

function readFrame(source, offset) {
  const length = readLength(source, offset)
  return { value: source.slice(length.offset, length.offset + length.value), offset: length.offset + length.value }
}
