// External catalogs: JustWatch (watch), Libby/OverDrive and Hoopla (read).
// All endpoints are the public, unauthenticated ones their own web apps use.
import { cacheGet, cacheSet } from './db.js';
import { bestByFormat, bookQuery, mainTitle, matches, norm } from './match.js';

const UA = 'WhereToFind/1.0 (+https://github.com/redreceipt/where-to-find)';
const COUNTRY = 'US';
const LANG = 'en';
const HOUR = 3600;

// ---- fetch helpers: concurrency limit, in-flight dedupe, SQLite cache ----
let active = 0;
const waiting = [];
async function limited(fn) {
  if (active >= 8) await new Promise((r) => waiting.push(r));
  active++;
  try { return await fn(); } finally { active--; waiting.shift()?.(); }
}

async function getJSON(url, opts = {}) {
  return limited(async () => {
    const res = await fetch(url, {
      ...opts,
      headers: { 'user-agent': UA, accept: 'application/json', ...opts.headers },
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) throw new Error(`${new URL(url).host} responded ${res.status}`);
    return res.json();
  });
}

const inflight = new Map();
async function cached(key, ttl, fn) {
  const hit = cacheGet(key);
  if (hit !== undefined) return hit;
  if (inflight.has(key)) return inflight.get(key);
  const p = fn().then((v) => { cacheSet(key, v, ttl); return v; }).finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}

// ---- JustWatch ----
const JW_IMG = 'https://images.justwatch.com';
const img = (path, profile, format) =>
  path ? JW_IMG + path.replace('{profile}', profile).replace('{format}', format) : null;
const TITLE_FIELDS = `id objectType
  content(country:${COUNTRY},language:"${LANG}"){title originalReleaseYear fullPath posterUrl}
  offers(country:${COUNTRY},platform:WEB){monetizationType standardWebURL retailPrice(language:"${LANG}")
    package{packageId clearName icon}}`;

async function justwatch(query, variables) {
  const j = await getJSON('https://apis.justwatch.com/graphql', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ query, variables }),
  });
  if (!j.data) throw new Error(`JustWatch: ${j.errors?.[0]?.message || 'no data'}`);
  return j.data;
}

const price = (p) => (p ? parseFloat(p.replace(/[^\d.]/g, '')) : Infinity);

export function shapeTitle(node) {
  if (!node?.content) return null;
  const offers = new Map();
  for (const o of node.offers || []) {
    const key = `${o.package.packageId}:${o.monetizationType}`;
    const prev = offers.get(key);
    if (prev && price(prev.price) <= price(o.retailPrice)) continue;
    offers.set(key, {
      packageId: o.package.packageId,
      name: o.package.clearName,
      icon: img(o.package.icon, 's100', 'png'),
      type: o.monetizationType,
      url: o.standardWebURL,
      price: o.retailPrice || null,
    });
  }
  return {
    id: node.id,
    kind: node.objectType === 'SHOW' ? 'show' : 'movie',
    title: node.content.title,
    year: node.content.originalReleaseYear,
    poster: img(node.content.posterUrl, 's166', 'jpg'),
    url: `https://www.justwatch.com${node.content.fullPath}`,
    offers: [...offers.values()],
  };
}

export const searchWatch = (q) => cached(`jw:search:${norm(q)}`, 6 * HOUR, async () => {
  const d = await justwatch(
    `query($q:String!){popularTitles(country:${COUNTRY},first:8,filter:{searchQuery:$q}){
      edges{node{...on MovieOrShow{${TITLE_FIELDS}}}}}}`,
    { q },
  );
  return d.popularTitles.edges.map((e) => shapeTitle(e.node)).filter(Boolean);
});

export const JW_ID = /^t[ms]\d{1,12}$/;

export async function watchTitles(ids) {
  const out = {};
  const need = [];
  for (const id of ids) {
    const hit = cacheGet(`jw:node:${id}`);
    if (hit !== undefined) out[id] = hit; else need.push(id);
  }
  for (let i = 0; i < need.length; i += 25) {
    const chunk = need.slice(i, i + 25);
    const d = await justwatch(`{${chunk.map((id, j) =>
      `t${j}:node(id:"${id}"){...on MovieOrShow{${TITLE_FIELDS}}}`).join(' ')}}`);
    chunk.forEach((id, j) => {
      const t = shapeTitle(d[`t${j}`]);
      cacheSet(`jw:node:${id}`, t, 12 * HOUR);
      out[id] = t;
    });
  }
  return out;
}

export const services = () => cached('jw:packages', 7 * 24 * HOUR, async () => {
  const d = await justwatch(`{packages(country:${COUNTRY},platform:WEB){packageId clearName icon monetizationTypes}}`);
  return d.packages
    .filter((p) => p.monetizationTypes.some((t) => ['FLATRATE', 'FREE', 'ADS'].includes(t)))
    .map((p) => ({ id: p.packageId, name: p.clearName, icon: img(p.icon, 's100', 'png') }))
    .sort((a, b) => a.name.localeCompare(b.name));
});

// ---- Libby / OverDrive ----
export const LIBRARY_KEY = /^[a-z0-9-]{2,40}$/;

export const findLibraries = (q) => cached(`libby:locate:${norm(q)}`, 7 * 24 * HOUR, async () => {
  const d = await getJSON(`https://locate.libbyapp.com/autocomplete/${encodeURIComponent(q)}`);
  const seen = new Map();
  for (const b of d.branches || []) {
    for (const s of b.systems || []) {
      if (s.fulfillmentId && !seen.has(s.fulfillmentId)) {
        seen.set(s.fulfillmentId, {
          key: s.fulfillmentId,
          name: s.name,
          place: [b.city, b.regionCode].filter(Boolean).join(', '),
        });
      }
    }
  }
  return [...seen.values()].slice(0, 15);
});

const libbySearch = (key, q) => cached(`libby:${key}:${norm(q)}`, 6 * HOUR, async () => {
  const d = await getJSON(`https://thunder.api.overdrive.com/v2/libraries/${key}/media?query=${encodeURIComponent(q)}&perPage=12`);
  return (d.items || [])
    .filter((i) => ['ebook', 'audiobook'].includes(i.type?.id))
    .map((i) => ({
      id: i.id,
      title: i.title,
      author: i.firstCreatorName || '',
      format: i.type.id,
      available: Boolean(i.isAvailable),
      copies: i.ownedCopies || 0,
      holds: i.holdsCount || 0,
      waitDays: i.estimatedWaitDays ?? null,
      cover: i.covers?.cover150Wide?.href || null,
      url: `https://libbyapp.com/library/${key}/search/query-${encodeURIComponent(q.toLowerCase())}/page-1/${i.id}`,
    }));
});

// ---- Hoopla ----
const HOOPLA_BOOKS = new Set(['EBOOK', 'AUDIOBOOK', 'COMIC']);

const hooplaSearch = (q) => cached(`hoopla:${norm(q)}`, 24 * HOUR, async () => {
  const d = await getJSON('https://patron-api-gateway.hoopladigital.com/graphql', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      query: `query($q:String!){search(criteria:{q:$q,pagination:{page:1,pageSize:30}}){
        hits{id title year kind{name} authors{name} primaryArtist{name} artKey}}}`,
      variables: { q },
    }),
  });
  return (d.data?.search?.hits || [])
    .filter((h) => HOOPLA_BOOKS.has(h.kind?.name))
    .map((h) => ({
      id: h.id,
      title: h.title,
      author: h.authors?.[0]?.name || h.primaryArtist?.name || '',
      format: h.kind.name.toLowerCase(),
      available: true,
      cover: h.artKey ? `https://cover.hoopladigital.com/${h.artKey}_270.jpeg` : null,
      url: `https://www.hoopladigital.com/title/${h.id}`,
    }));
});

// Availability of one known book across the user's libraries and Hoopla.
export async function bookAvailability({ title, author }, libraries, withHoopla) {
  const q = bookQuery(title, author);
  const pick = (rs) => bestByFormat(rs.filter((r) => matches(r, title, author)));
  const [libby, hoopla] = await Promise.all([
    Promise.all(libraries.map((key) => libbySearch(key, q)
      .then((rs) => ({ key, results: pick(rs) }))
      .catch((e) => ({ key, results: [], error: e.message })))),
    withHoopla ? hooplaSearch(mainTitle(title)).then(pick).catch(() => []) : [],
  ]);
  return { libby, hoopla };
}

// Free-text book search: group results by title + author across sources.
export async function searchBooks(q, libraries, withHoopla) {
  const [libby, hoopla] = await Promise.all([
    Promise.all(libraries.map((key) => libbySearch(key, q).then((rs) => rs.map((r) => ({ ...r, key }))).catch(() => []))),
    withHoopla ? hooplaSearch(q).catch(() => []) : [],
  ]);
  const groups = new Map();
  const group = (r) => {
    const k = `${norm(mainTitle(r.title))}|${norm(r.author).split(' ').pop()}`;
    if (!groups.has(k)) groups.set(k, { title: r.title, author: r.author, cover: r.cover, libby: {}, hoopla: [] });
    return groups.get(k);
  };
  for (const r of libby.flat()) (group(r).libby[r.key] ||= []).push(r);
  for (const r of hoopla) group(r).hoopla.push(r);
  // Catalog search also matches descriptions; keep titles whose title or author has every search word.
  const words = norm(q).split(' ').filter((w) => w.length > 1);
  const all = [...groups.values()];
  const relevant = all.filter((g) => {
    const text = ` ${norm(`${g.title} ${g.author}`)} `;
    return words.every((w) => text.includes(` ${w}`));
  });
  return (relevant.length ? relevant : all.slice(0, 5)).slice(0, 12).map((g) => ({
    title: g.title,
    author: g.author,
    cover: g.cover,
    libby: libraries.map((key) => ({ key, results: bestByFormat(g.libby[key] || []) })),
    hoopla: bestByFormat(g.hoopla),
  }));
}
