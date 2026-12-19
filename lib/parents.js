// Parents' guide from Common Sense Media's public review pages.
// Content details only: CSM's age recommendation and star rating are never
// read here, so they can never be shown. That call stays with the parent.
import { cacheGet, cacheSet } from './db.js';
import { mainTitle, norm } from './match.js';

const UA = 'WhereToFind/1.0 (+https://github.com/redreceipt/where-to-find)';
const BASE = 'https://www.commonsensemedia.org';
const HOUR = 3600;
// Review pages live under one path per media type; the kind filter is also
// what keeps a book's guide off the movie card of the same name.
const PATHS = { movie: '/movie-reviews/', show: '/tv-reviews/', book: '/book-reviews/' };
// The content categories parents check first, in a fixed order. Anything
// else CSM shows (positive messages, role models, representation, ...)
// follows in the order the page lists it.
const ORDER = [
  'Violence & Scariness',
  'Sex, Romance & Nudity',
  'Language',
  'Drinking, Drugs & Smoking',
  'Products & Purchases',
];

async function get(url, accept) {
  const res = await fetch(url, {
    headers: { 'user-agent': UA, accept },
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`${new URL(url).host} responded ${res.status}`);
  return res;
}

// ---- text helpers ----
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decode = (s) => String(s ?? '')
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
  .replace(/&([a-z]+);/gi, (m, name) => ENTITIES[name.toLowerCase()] ?? m);
const text = (html) => decode(String(html ?? '').replace(/<[^>]+>/g, ' '))
  .replace(/\s+/g, ' ')
  .replace(/\s+([.,;:!?%)\]])/g, '$1') // tag stripping leaves "( The Martian )"
  .replace(/([(\[])\s+/g, '$1')
  .trim();

// ---- matching ----
// A wrong title's guide is worse than none, so matches must be exact after
// normalization. mainTitle equality is a weaker tier (it drops subtitles,
// so "Dune: Part Two" and "Dune" collide) and only counts when no exact
// candidate exists; the year/author check on the loaded page is the guard.
// CSM names series books "Dune, Book 1" where catalogs just say "Dune".
const clean = (t) => norm(String(t ?? '').replace(/,?\s+book\s+\d+$/i, ''));
export function titleTier(want, got) {
  if (!want || !got) return 0;
  if (clean(want) === clean(got)) return 2;
  if (clean(mainTitle(want)) === clean(mainTitle(got))) return 1;
  return 0;
}
// "Andy Weir" and "Weir, Andy" both reduce to "weir".
const surname = (a) => {
  const s = String(a ?? '');
  return norm(s.includes(',') ? s.split(',')[0] : s).split(' ').pop() || '';
};

// Verify a parsed page really is the requested title before showing it.
// The slug is never trusted on its own.
export function verifyGuide(guide, { title, year, author }) {
  if (!guide || !titleTier(title, guide.title)) return false;
  if (year && guide.year && Math.abs(year - guide.year) > 1) return false;
  if (author && surname(author) && surname(guide.author) !== surname(author)) return false;
  return true;
}

// ---- parsing ----
// JSON-LD carries title, official rating, genre and (for books) author.
// Only those fields are read; audience and rating values are left alone.
function jsonLd(html) {
  for (const m of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
    let data;
    try { data = JSON.parse(m[1]); } catch { continue; }
    const nodes = Array.isArray(data['@graph']) ? data['@graph'] : [data];
    const node = nodes.find((n) => ['Movie', 'TVSeries', 'Book'].includes(n['@type']));
    if (node) return node;
  }
  return {};
}

// The details list: <span class="detail--premiere-date">April 12, 2024</span>
const detail = (html, name) => {
  const m = html.match(new RegExp(`class="detail--${name}">([\\s\\S]*?)</span>`));
  return m ? text(m[1]) || null : null;
};
const yearOf = (s) => Number(String(s ?? '').match(/\b(18|19|20)\d{2}\b/)?.[0]) || null;

function runtime(html, ld) {
  const shown = detail(html, 'running-time');
  if (shown) return shown;
  const iso = String(ld.duration ?? '').match(/^PT(?:(\d+)H)?(?:(\d+)M)?$/);
  if (!iso) return null;
  const mins = Number(iso[1] || 0) * 60 + Number(iso[2] || 0);
  return mins ? `${mins} minutes` : null;
}

// Category blocks are slider slides: heading, amount dots (filled circles
// are the 0-5 score), a teaser word ("none" to "a lot") and the detail
// paragraph. The first slide is the Parents Need to Know summary.
function slides(html) {
  let summary = null;
  const categories = [];
  for (const chunk of html.split('<li class="slider__slide">').slice(1)) {
    // Drop the "flag iffy content" promo block at the end of some slides so
    // its text is never mistaken for the category detail.
    const slide = chunk.split('</li>')[0].split('content-grid-item-extra')[0];
    const name = text(slide.match(/<h3>([\s\S]*?)<\/h3>/)?.[1]);
    if (!name) continue;
    const paras = [...slide.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/g)].map((m) => text(m[1])).filter(Boolean);
    if (name === 'Parents Need to Know') {
      // Join the summary paragraphs, dropping CSM's sign-up prompts.
      summary = paras.filter((p) => !/sign up/i.test(p)).join(' ') || null;
      continue;
    }
    // "Follow" is page furniture ("Based on N parent reviews"), not content.
    if (name === 'Follow' || !paras[0]) continue;
    if (categories.some((c) => c.name === name)) continue;
    categories.push({
      name,
      teaser: text(slide.match(/rating__teaser">([\s\S]*?)<\/span>/)?.[1]) || null,
      score: (slide.match(/icon-circle-solid active/g) || []).length,
      detail: paras[0],
    });
  }
  const rank = (c) => {
    const i = ORDER.indexOf(c.name);
    return i === -1 ? ORDER.length : i;
  };
  categories.sort((a, b) => rank(a) - rank(b)); // stable: rest keep page order
  return { summary, categories };
}

export function parseGuide(html, kind, url) {
  const ld = jsonLd(html);
  const title = ld.name || text(html.match(/<title>([^<]*)<\/title>/)?.[1]).replace(/\s*-\s*Parents' Guide.*$/, '') || null;
  const { summary, categories } = slides(html);
  if (!title || (!summary && !categories.length)) return null;
  const dateText = kind === 'movie'
    ? detail(html, 'release-dates-theaters') || detail(html, 'release-dates-dvd')
    : kind === 'show' ? detail(html, 'premiere-date') : detail(html, 'publication-date');
  const author = kind === 'book'
    ? (Array.isArray(ld.author) ? ld.author[0]?.name : ld.author?.name) || detail(html, 'authors')
    : null;
  return {
    kind,
    title,
    year: yearOf(dateText) || yearOf(ld.datePublished) || yearOf(ld.dateCreated),
    rating: ld.contentRating || detail(html, 'mpaa-rating') || detail(html, 'tv-rating'),
    genre: (Array.isArray(ld.genre) ? ld.genre[0] : ld.genre) || detail(html, 'genre'),
    runtime: kind === 'book' ? null : runtime(html, ld),
    pages: kind === 'book' ? detail(html, 'pages') : null,
    author: author || null,
    summary,
    categories,
    url,
  };
}

// ---- lookup ----
// The endpoint CSM's own header search uses. Returns the top few matches
// across media types; we keep only this kind's reviews with a title match.
async function candidates(kind, title) {
  const q = mainTitle(title) || title;
  const res = await get(`${BASE}/ajax/autocomplete/search/${encodeURIComponent(q)}`, 'application/json');
  const data = await res.json().catch(() => []);
  const items = (Array.isArray(data) ? data[0]?.items : null) || [];
  const scored = items
    .filter((i) => typeof i?.url === 'string' && i.url.startsWith(PATHS[kind]))
    .map((i) => ({ ...i, tier: titleTier(title, i.title) }))
    .filter((i) => i.tier > 0);
  const best = Math.max(0, ...scored.map((i) => i.tier));
  return scored.filter((i) => i.tier === best);
}

async function fetchGuide(kind, path) {
  const url = BASE + path;
  const res = await get(url, 'text/html');
  return parseGuide(await res.text(), kind, url);
}

// Returns the guide, or null when CSM has no confident match. Throws on
// upstream failure so the server can say "unavailable" instead of
// "not found". Guides change rarely: cache a hit for a week, a miss for
// a day so a newly published review shows up within 24 hours.
export async function lookupParents({ kind, title, year, author }) {
  const key = `csm:${kind}:${clean(mainTitle(title))}:${year || ''}:${surname(author)}`;
  const hit = cacheGet(key);
  if (hit !== undefined) return hit;

  const found = await candidates(kind, title);
  let guide = null;
  if (found.length && found.length <= 4) {
    const verified = [];
    let fetched = 0;
    let firstError = null;
    for (const c of found) {
      try {
        const g = await fetchGuide(kind, c.url);
        fetched++;
        if (verifyGuide(g, { title, year, author })) verified.push(g);
      } catch (e) {
        firstError ??= e;
      }
    }
    // Every page failed to load: that is "unavailable", not "not found",
    // and it must not be cached as a miss.
    if (!fetched && firstError) throw firstError;
    // Exactly one verified match or none at all: never guess between two.
    if (verified.length === 1) [guide] = verified;
  }
  cacheSet(key, guide, guide ? 7 * 24 * HOUR : 24 * HOUR);
  return guide;
}
