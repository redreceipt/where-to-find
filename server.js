import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { pruneCache } from './lib/db.js';
import * as src from './lib/sources.js';
import { lookupParents } from './lib/parents.js';

const PORT = Number(process.env.PORT) || 8000;
const PUBLIC = new URL('./public/', import.meta.url).pathname;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' };

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

const str = (v, max) => String(v ?? '').trim().slice(0, max);

async function api(url) {
  const q = url.searchParams;
  switch (url.pathname) {
    case '/api/libraries': {
      const term = str(q.get('q'), 80);
      return { libraries: term.length < 2 ? [] : await src.findLibraries(term) };
    }
    case '/api/search': {
      const term = str(q.get('q'), 120);
      if (!term) return { watch: [], books: [] };
      const type = q.get('type') || 'all';
      const libraries = String(q.get('libraries') || '').split(',').filter((k) => src.LIBRARY_KEY.test(k)).slice(0, 5);
      const [watch, books] = await Promise.all([
        type === 'books' ? [] : src.searchWatch(term).catch((e) => ({ error: e.message })),
        type === 'watch' ? [] : src.searchBooks(term, libraries),
      ]);
      return { watch, books };
    }
    case '/api/parents': {
      const kind = q.get('kind');
      const title = str(q.get('title'), 120);
      const author = str(q.get('author'), 120);
      const y = Number(q.get('year'));
      const year = y >= 1800 && y <= 2100 ? y : null;
      if (!['movie', 'show', 'book'].includes(kind) || !title) return { guide: null };
      try {
        return { guide: await lookupParents({ kind, title, year, author }) };
      } catch (e) {
        // A CSM outage should not break the card: say unavailable, which
        // the UI shows differently from "no guide found".
        console.error('parents', kind, title, e.message);
        return { guide: null, error: 'Parents’ guide unavailable right now.' };
      }
    }
    default: throw new HttpError(404, 'Not found.');
  }
}

async function serveStatic(res, pathname) {
  const file = pathname === '/'
    ? join(PUBLIC, 'index.html')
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
    if (req.method !== 'GET') throw new HttpError(405, 'Method not allowed.');
    if (url.pathname.startsWith('/api/')) {
      const data = await api(url);
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify(data));
    } else {
      await serveStatic(res, url.pathname);
    }
  } catch (e) {
    const status = e.status || 502;
    if (!e.status) console.error(req.method, url.pathname, e);
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: e.status ? e.message : 'Upstream error, try again.' }));
  }
});

setInterval(pruneCache, 6 * 3600 * 1000).unref();
server.listen(PORT, () => console.log(`Where To Find listening on :${PORT}`));
