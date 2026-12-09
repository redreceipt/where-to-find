import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import * as db from './lib/db.js';
import * as src from './lib/sources.js';
import { goodreadsCsvItems } from './lib/goodreads.js';

const PORT = Number(process.env.PORT) || 8000;
const PUBLIC = new URL('./public/', import.meta.url).pathname;
// Local development only: simulate exe.dev login headers, e.g. DEV_USER=dev1:me@example.com
const DEV_USER = process.env.DEV_USER;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' };
const PAGES = new Set(['/', '/lists', '/settings', '/import']);

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

// exe.dev's proxy adds these headers for signed-in users ("Login with exe").
function currentUser(req) {
  let id = req.headers['x-exedev-userid'];
  let email = req.headers['x-exedev-email'] || '';
  if (!id && DEV_USER) [id, email] = DEV_USER.split(':');
  return id ? db.upsertUser(String(id), String(email)) : null;
}

const requireUser = (user) => {
  if (!user) throw new HttpError(401, 'Log in first.');
  return user;
};

async function readJson(req, limit = 4_000_000) {
  if (!String(req.headers['content-type']).startsWith('application/json')) throw new HttpError(415, 'Send JSON.');
  // CSRF: browsers send Origin on cross-site POSTs; reject any that is not ours.
  const origin = req.headers.origin;
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  if (origin) {
    let same = false;
    try { same = new URL(origin).host === host; } catch {}
    if (!same) throw new HttpError(403, 'Cross-origin request refused.');
  }
  let size = 0;
  const chunks = [];
  for await (const c of req) {
    size += c.length;
    if (size > limit) throw new HttpError(413, 'Request too large.');
    chunks.push(c);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString() || '{}'); } catch { throw new HttpError(400, 'Invalid JSON.'); }
}

const str = (v, max) => String(v ?? '').trim().slice(0, max);

function libraryKeys(param, user) {
  const keys = param != null
    ? String(param).split(',').filter(Boolean)
    : (user?.settings.libraries || []).map((l) => l.key);
  return keys.filter((k) => src.LIBRARY_KEY.test(k)).slice(0, 5);
}

const SOURCES = { goodreads: 'https://www.goodreads.com/', justwatch: 'https://www.justwatch.com/' };

function cleanItems(source, items) {
  if (!Array.isArray(items) || items.length > 5000) throw new HttpError(400, 'items must be an array of at most 5000.');
  const kinds = source === 'goodreads' ? ['book'] : ['movie', 'show'];
  return items.flatMap((i) => {
    const extId = str(i?.extId, 40);
    const title = str(i?.title, 300);
    if (!extId || !title || !kinds.includes(i.kind)) return [];
    if (source === 'justwatch' && !src.JW_ID.test(extId)) return [];
    const url = typeof i.url === 'string' && i.url.startsWith(SOURCES[source]) ? i.url.slice(0, 500) : null;
    return [{
      extId, kind: i.kind, title, url,
      author: str(i.author, 200),
      year: Number.isInteger(i.year) ? i.year : null,
      status: i.status === 'current' ? 'current' : 'want',
    }];
  });
}

function cleanSettings(body, current) {
  const s = { ...current };
  if (Array.isArray(body.libraries)) {
    s.libraries = body.libraries
      .filter((l) => src.LIBRARY_KEY.test(l?.key))
      .slice(0, 5)
      .map((l) => ({ key: l.key, name: str(l.name, 120) || l.key }));
  }
  if (Array.isArray(body.services)) s.services = [...new Set(body.services.filter(Number.isInteger))].slice(0, 200);
  if (typeof body.hoopla === 'boolean') s.hoopla = body.hoopla;
  return s;
}

const me = (user) => user && {
  email: user.email,
  settings: user.settings,
  syncs: db.listSyncs(user.id),
};

async function api(req, url, user) {
  const p = url.pathname;
  const q = url.searchParams;
  const route = `${req.method} ${p}`;
  switch (route) {
    case 'GET /api/me': return { user: me(user) };
    case 'PUT /api/settings': {
      const u = requireUser(user);
      const settings = cleanSettings(await readJson(req), u.settings);
      db.saveSettings(u.id, settings);
      return { user: me({ ...u, settings }) };
    }
    case 'DELETE /api/me': {
      await readJson(req);
      db.deleteUser(requireUser(user).id);
      return { ok: true };
    }
    case 'GET /api/libraries': {
      const term = str(q.get('q'), 80);
      return { libraries: term.length < 2 ? [] : await src.findLibraries(term) };
    }
    case 'GET /api/services': return { services: await src.services() };
    case 'GET /api/search': {
      const term = str(q.get('q'), 120);
      if (!term) return { watch: [], books: [] };
      const type = q.get('type') || 'all';
      const hoopla = q.has('hoopla') ? q.get('hoopla') === '1' : (user?.settings.hoopla ?? true);
      const [watch, books] = await Promise.all([
        type === 'books' ? [] : src.searchWatch(term).catch((e) => ({ error: e.message })),
        type === 'watch' ? [] : src.searchBooks(term, libraryKeys(q.get('libraries'), user), hoopla),
      ]);
      return { watch, books };
    }
    case 'POST /api/watch': {
      const { ids } = await readJson(req, 100_000);
      if (!Array.isArray(ids) || ids.length > 100 || !ids.every((id) => src.JW_ID.test(id))) {
        throw new HttpError(400, 'ids must be up to 100 JustWatch ids.');
      }
      return { titles: await src.watchTitles(ids) };
    }
    case 'GET /api/book': {
      const title = str(q.get('title'), 300);
      if (!title) throw new HttpError(400, 'title required');
      const hoopla = q.has('hoopla') ? q.get('hoopla') === '1' : (user?.settings.hoopla ?? true);
      return src.bookAvailability({ title, author: str(q.get('author'), 200) }, libraryKeys(q.get('libraries'), user), hoopla);
    }
    case 'GET /api/items': return { items: db.listItems(requireUser(user).id) };
    case 'POST /api/import': {
      const u = requireUser(user);
      const body = await readJson(req);
      let source = body.source;
      let items;
      if (source === 'goodreads-csv') {
        try { items = goodreadsCsvItems(str(body.csv, 4_000_000)); } catch (e) { throw new HttpError(400, e.message); }
        source = 'goodreads';
      } else if (source === 'goodreads' || source === 'justwatch') {
        items = body.items;
      } else throw new HttpError(400, 'Unknown source.');
      const clean = cleanItems(source, items);
      db.replaceItems(u.id, source, clean);
      return { imported: clean.length, user: me(u) };
    }
    default: throw new HttpError(404, 'Not found.');
  }
}

async function serveStatic(res, pathname) {
  const file = PAGES.has(pathname)
    ? join(PUBLIC, pathname === '/import' ? 'import.html' : 'index.html')
    : join(PUBLIC, normalize(pathname).replace(/^(\.\.[/\\])+/, ''));
  if (!file.startsWith(PUBLIC)) throw new HttpError(404, 'Not found.');
  const body = await readFile(file).catch(() => { throw new HttpError(404, 'Not found.'); });
  res.writeHead(200, {
    'content-type': TYPES[extname(file)] || 'application/octet-stream',
    'cache-control': 'no-cache',
    'x-content-type-options': 'nosniff',
  });
  res.end(body);
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://local');
  try {
    if (url.pathname.startsWith('/api/')) {
      const data = await api(req, url, currentUser(req));
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify(data));
    } else if (req.method === 'GET') {
      await serveStatic(res, url.pathname);
    } else throw new HttpError(405, 'Method not allowed.');
  } catch (e) {
    const status = e.status || 502;
    if (!e.status) console.error(req.method, url.pathname, e);
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: e.status ? e.message : 'Upstream error, try again.' }));
  }
});

setInterval(() => db.pruneCache(), 6 * 3600 * 1000).unref();
server.listen(PORT, () => console.log(`Where To Find listening on :${PORT}`));
