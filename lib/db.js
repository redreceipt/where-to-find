import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.env.DATA_DIR || new URL('../data/', import.meta.url).pathname;
mkdirSync(dir, { recursive: true });
const db = new DatabaseSync(join(dir, 'wheretofind.db'));

db.exec(`
PRAGMA journal_mode = WAL;
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL DEFAULT '',
  settings TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS items (
  user_id TEXT NOT NULL,
  source TEXT NOT NULL,
  ext_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  author TEXT NOT NULL DEFAULT '',
  year INTEGER,
  url TEXT,
  status TEXT NOT NULL,
  position INTEGER NOT NULL,
  PRIMARY KEY (user_id, source, ext_id)
);
CREATE TABLE IF NOT EXISTS syncs (
  user_id TEXT NOT NULL,
  source TEXT NOT NULL,
  synced_at INTEGER NOT NULL,
  count INTEGER NOT NULL,
  PRIMARY KEY (user_id, source)
);
CREATE TABLE IF NOT EXISTS cache (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
`);

export const DEFAULT_SETTINGS = { libraries: [], services: [], hoopla: true };
const now = () => Math.floor(Date.now() / 1000);

export function upsertUser(id, email) {
  db.prepare(`INSERT INTO users (id, email, created_at) VALUES (?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET email = excluded.email`).run(id, email, now());
  const row = db.prepare('SELECT id, email, settings FROM users WHERE id = ?').get(id);
  return { id: row.id, email: row.email, settings: { ...DEFAULT_SETTINGS, ...JSON.parse(row.settings) } };
}

export function saveSettings(id, settings) {
  db.prepare('UPDATE users SET settings = ? WHERE id = ?').run(JSON.stringify(settings), id);
}

export function replaceItems(userId, source, items) {
  db.exec('BEGIN');
  try {
    db.prepare('DELETE FROM items WHERE user_id = ? AND source = ?').run(userId, source);
    const ins = db.prepare(`INSERT OR IGNORE INTO items
      (user_id, source, ext_id, kind, title, author, year, url, status, position)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    items.forEach((i, n) => ins.run(userId, source, i.extId, i.kind, i.title, i.author, i.year, i.url, i.status, n));
    db.prepare(`INSERT INTO syncs (user_id, source, synced_at, count) VALUES (?, ?, ?, ?)
      ON CONFLICT(user_id, source) DO UPDATE SET synced_at = excluded.synced_at, count = excluded.count`)
      .run(userId, source, now(), items.length);
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

export const listItems = (userId) => db.prepare(
  `SELECT source, ext_id AS extId, kind, title, author, year, url, status FROM items
   WHERE user_id = ? ORDER BY status = 'current' DESC, position`).all(userId);

export const listSyncs = (userId) => db.prepare(
  'SELECT source, synced_at AS syncedAt, count FROM syncs WHERE user_id = ?').all(userId);

export function deleteUser(userId) {
  for (const t of ['items', 'syncs']) db.prepare(`DELETE FROM ${t} WHERE user_id = ?`).run(userId);
  db.prepare('DELETE FROM users WHERE id = ?').run(userId);
}

export function cacheGet(key) {
  const row = db.prepare('SELECT value, expires_at FROM cache WHERE key = ?').get(key);
  return row && row.expires_at > now() ? JSON.parse(row.value) : undefined;
}

export function cacheSet(key, value, ttlSeconds) {
  db.prepare('INSERT OR REPLACE INTO cache (key, value, expires_at) VALUES (?, ?, ?)')
    .run(key, JSON.stringify(value), now() + ttlSeconds);
}

export const pruneCache = () => db.prepare('DELETE FROM cache WHERE expires_at <= ?').run(now());
