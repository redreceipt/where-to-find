// SQLite cache for catalog lookups. No user data is stored.
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.env.DATA_DIR || new URL('../data/', import.meta.url).pathname;
mkdirSync(dir, { recursive: true });
const db = new DatabaseSync(join(dir, 'wheretofind.db'));

db.exec(`
PRAGMA journal_mode = WAL;
DROP TABLE IF EXISTS users;
DROP TABLE IF EXISTS items;
DROP TABLE IF EXISTS syncs;
CREATE TABLE IF NOT EXISTS cache (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
`);

const now = () => Math.floor(Date.now() / 1000);

export function cacheGet(key) {
  const row = db.prepare('SELECT value, expires_at FROM cache WHERE key = ?').get(key);
  return row && row.expires_at > now() ? JSON.parse(row.value) : undefined;
}

export function cacheSet(key, value, ttlSeconds) {
  db.prepare('INSERT OR REPLACE INTO cache (key, value, expires_at) VALUES (?, ?, ?)')
    .run(key, JSON.stringify(value), now() + ttlSeconds);
}

export const pruneCache = () => db.prepare('DELETE FROM cache WHERE expires_at <= ?').run(now());
