import { DatabaseSync } from 'node:sqlite'
import { closeSync, constants, lstatSync, mkdirSync, openSync } from 'node:fs'
import { join, resolve } from 'node:path'

// Local-only alternative to the hosted Redis adapter. It opens no listener.
// A trusted HTTPS (or loopback-only secure-context) server may inject it into
// the same resumable-session request handler. Keep this database outside the
// repository, web root and normal save files; its directory is owner-only.
const KEY = /^resume:v1:[a-f0-9]{48}$/
const WINDOW = 60 * 60 * 1000

function assertPrivate(path, kind) {
  const info = lstatSync(path)
  const validType = kind === 'directory' ? info.isDirectory() : info.isFile()
  if (!validType || info.isSymbolicLink() || (info.mode & 0o077) !== 0 || (typeof process.getuid === 'function' && info.uid !== process.getuid())) throw new Error('Resumable session storage must be owner-only and not a symbolic link')
}

export function createLocalResumableStore({ directory, now = Date.now } = {}) {
  if (typeof directory !== 'string' || !directory.trim()) throw new Error('Private local session storage directory is required')
  const root = resolve(directory)
  mkdirSync(root, { mode: 0o700, recursive: true })
  assertPrivate(root, 'directory')
  const path = join(root, 'resumable-sessions.sqlite')
  try { closeSync(openSync(path, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600)) } catch (error) { if (error?.code !== 'EEXIST') throw error }
  assertPrivate(path, 'file')
  const db = new DatabaseSync(path)
  db.exec(`PRAGMA journal_mode = DELETE; PRAGMA synchronous = FULL; PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS sessions (key TEXT PRIMARY KEY, revision INTEGER NOT NULL, payload TEXT NOT NULL, expires_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS creation_quota (id INTEGER PRIMARY KEY CHECK(id=1), window_start INTEGER NOT NULL, count INTEGER NOT NULL);`)
  function transact(work) {
    db.exec('BEGIN IMMEDIATE')
    try { const result = work(); db.exec('COMMIT'); return result } catch (error) { db.exec('ROLLBACK'); throw error }
  }
  function validateKey(key) { if (typeof key !== 'string' || !KEY.test(key)) throw new Error('Invalid local session key'); return key }
  const find = db.prepare('SELECT revision, payload, expires_at FROM sessions WHERE key=?')
  return {
    async allowCreate() {
      return transact(() => {
        const stamp = now()
        const row = db.prepare('SELECT window_start, count FROM creation_quota WHERE id=1').get()
        if (!row || row.window_start + WINDOW <= stamp) {
          db.prepare('INSERT INTO creation_quota(id, window_start, count) VALUES (1, ?, 1) ON CONFLICT(id) DO UPDATE SET window_start=excluded.window_start, count=1').run(stamp)
          db.prepare('DELETE FROM sessions WHERE expires_at<=?').run(stamp)
          return true
        }
        if (row.count >= 100) return false
        db.prepare('UPDATE creation_quota SET count=count+1 WHERE id=1').run()
        return true
      })
    },
    async getWithMetadata(key) {
      const row = find.get(validateKey(key))
      if (!row || row.expires_at <= now()) return null
      return { data: JSON.parse(row.payload), etag: String(row.revision) }
    },
    async setJSON(key, data, options = {}) {
      validateKey(key)
      const create = options.onlyIfNew === true
      const update = typeof options.onlyIfMatch === 'string' && /^\d+$/.test(options.onlyIfMatch)
      if (create === update || !Number.isSafeInteger(data?.expiresAt)) throw new Error('Local session write requires one fence')
      return transact(() => {
        const stamp = now()
        if (data.expiresAt <= stamp) return { modified: false }
        const previous = find.get(key)
        if (create) {
          if (previous) return { modified: false }
          db.prepare('INSERT INTO sessions(key, revision, payload, expires_at) VALUES (?, 1, ?, ?)').run(key, JSON.stringify(data), data.expiresAt)
          return { modified: true, etag: '1' }
        }
        if (!previous || previous.expires_at <= stamp || String(previous.revision) !== options.onlyIfMatch || previous.expires_at !== data.expiresAt) return { modified: false }
        const revision = previous.revision + 1
        db.prepare('UPDATE sessions SET revision=?, payload=? WHERE key=?').run(revision, JSON.stringify(data), key)
        return { modified: true, etag: String(revision) }
      })
    },
    close() { db.close() }
  }
}
