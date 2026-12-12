const $ = (sel, el = document) => el.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const app = $('#app');

async function api(path) {
  const res = await fetch(path);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || res.statusText);
  return data;
}

// Your libraries live only in this browser.
const KEY = 'wtf.libraries';
const libraries = () => { try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch { return []; } };
const setLibraries = (libs) => localStorage.setItem(KEY, JSON.stringify(libs));
const libName = (key) => libraries().find((l) => l.key === key)?.name || key;

// ---- rendering helpers ----
const line = (label, inner) => `<div class="line"><span class="label">${label}</span>${inner}</div>`;
const cover = (src) => (src ? `<img class="cover" src="${esc(src)}" alt="" loading="lazy">` : '<div class="cover blank"></div>');
const ext = (url, inner, cls = 'chip') => `<a class="${cls}" href="${esc(url)}" target="_blank" rel="noopener">${inner}</a>`;
const num = (p) => parseFloat(String(p).replace(/[^\d.]/g, ''));

const offerChip = (o) => ext(o.url,
  `${o.icon ? `<img src="${esc(o.icon)}" alt="">` : ''}${esc(o.name)}${o.price ? ` <span class="muted">${esc(o.price)}</span>` : ''}`);

function watchLines(t) {
  const of = (...types) => t.offers.filter((o) => types.includes(o.type));
  const stream = of('FLATRATE');
  const free = of('FREE', 'ADS');
  const paid = of('RENT', 'BUY');
  let html = '';
  if (stream.length) html += line('Stream', stream.map(offerChip).join(''));
  if (free.length) html += line('Free', free.map(offerChip).join(''));
  if (paid.length) {
    const from = (type) => {
      const prices = paid.filter((o) => o.type === type && o.price).map((o) => num(o.price));
      return prices.length ? `${type === 'RENT' ? 'Rent' : 'Buy'} from $${Math.min(...prices).toFixed(2)}` : '';
    };
    const summary = [from('RENT'), from('BUY')].filter(Boolean).join(' · ') || 'Rent or buy';
    html += line('', `<details><summary>${summary}</summary><div class="line">${paid.map(offerChip).join('')}</div></details>`);
  }
  return html || line('', '<span class="muted small">Not streaming in the US right now.</span>');
}

const FORMAT = { ebook: 'eBook', audiobook: 'Audiobook', comic: 'Comic' };
const wait = (d) => (d == null ? '' : d <= 13 ? ` · ~${d} days` : ` · ~${Math.round(d / 7)} wks`);
const libbyChip = (r) => (r.available
  ? ext(r.url, `${FORMAT[r.format]} · available`, 'chip ok')
  : ext(r.url, `${FORMAT[r.format]} · ${r.holds ? `${r.holds} hold${r.holds === 1 ? '' : 's'}` : 'checked out'}${wait(r.waitDays)}`, 'chip wait'));

function bookLines(b) {
  let html = '';
  for (const l of b.libby) {
    html += line(esc(libName(l.key)), l.results.length ? l.results.map(libbyChip).join('') : '<span class="muted small">Not in Libby catalog</span>');
  }
  if (b.hoopla.length) html += line('Hoopla', b.hoopla.map((r) => ext(r.url, `${FORMAT[r.format]} · instant`, 'chip ok')).join(''));
  return html;
}

// ---- parents' guide: content details from Common Sense Media, no age verdict.
// Loaded lazily the first time the fold opens, so search stays fast and CSM
// is only hit for items actually opened.
const KIND = { movie: 'Movie', show: 'TV', book: 'Book' };
const parentsFold = (kind, title, year, author) => line('', `<details class="parents" data-kind="${kind}"
  data-title="${esc(title)}" data-year="${year ?? ''}" data-author="${esc(author ?? '')}">
  <summary>Parents’ guide</summary><div class="parents-body"></div></details>`);

const dots = (score) => `<span class="dots" role="img" aria-label="${score} of 5">${[1, 2, 3, 4, 5]
  .map((n) => `<i class="${n <= score ? 'on' : ''}"></i>`).join('')}</span>`;

function guideHtml(g) {
  const meta = [KIND[g.kind], g.year, g.rating, g.genre].filter(Boolean).join(' · ');
  const chips = [g.rating, g.runtime, g.pages ? `${g.pages} pages` : null].filter(Boolean)
    .map((c) => `<span class="chip">${esc(c)}</span>`).join('');
  let html = `<div class="muted small">${esc(meta)}</div>`;
  if (chips) html += `<div class="line">${chips}</div>`;
  if (g.summary) html += `<h4>Parents need to know</h4><p>${esc(g.summary)}</p>`;
  for (const c of g.categories) {
    html += `<h4>${esc(c.name)}${c.teaser ? ` <span class="teaser">${esc(c.teaser.toUpperCase())}</span>` : ''} ${dots(c.score)}</h4>
      <p>${esc(c.detail)}</p>`;
  }
  return html + `<p class="muted small">Content details from Common Sense Media. ${ext(g.url, 'Read the full review', '')}</p>`;
}

function wireParents(results) {
  results.addEventListener('toggle', async (e) => {
    const d = e.target;
    if (!d.classList?.contains('parents') || !d.open || d.dataset.loaded) return;
    d.dataset.loaded = '1';
    const body = $('.parents-body', d);
    body.innerHTML = '<p class="muted small">Loading…</p>';
    const params = new URLSearchParams({
      kind: d.dataset.kind, title: d.dataset.title, year: d.dataset.year, author: d.dataset.author,
    });
    try {
      const { guide, error } = await api(`/api/parents?${params}`);
      if (error) delete d.dataset.loaded; // unavailable: let a reopen retry
      body.innerHTML = guide ? guideHtml(guide)
        : `<p class="muted small">${esc(error || 'No parents’ guide found on Common Sense Media.')}</p>`;
    } catch {
      delete d.dataset.loaded;
      body.innerHTML = '<p class="muted small">Parents’ guide unavailable right now.</p>';
    }
  }, true); // toggle does not bubble, so listen in the capture phase
}

// ---- library picker ----
function libraryEditor(el, onChange) {
  let timer;
  const render = () => {
    const libs = libraries();
    el.innerHTML = `<ul class="list">${libs.map((l) => `<li><span>${esc(l.name)} <span class="muted small">${esc(l.key)}</span></span>
      <button data-rm="${esc(l.key)}">Remove</button></li>`).join('') || '<li class="muted">No library yet.</li>'}</ul>
      ${libs.length < 5 ? '<input type="text" class="libq" placeholder="Find your library by city or name" style="margin-top:.6rem"><ul class="list libres"></ul>' : ''}`;
  };
  render();
  el.addEventListener('click', (e) => {
    const rm = e.target.dataset.rm;
    const add = e.target.closest('[data-add]')?.dataset.add;
    if (rm) setLibraries(libraries().filter((l) => l.key !== rm));
    if (add) {
      const lib = JSON.parse(add);
      if (!libraries().some((l) => l.key === lib.key)) setLibraries([...libraries(), lib]);
    }
    if (rm || add) onChange();
  });
  el.addEventListener('input', (e) => {
    if (!e.target.matches('.libq')) return;
    clearTimeout(timer);
    timer = setTimeout(async () => {
      const q = e.target.value.trim();
      const out = $('.libres', el);
      if (q.length < 2) { out.innerHTML = ''; return; }
      const { libraries: found } = await api(`/api/libraries?q=${encodeURIComponent(q)}`);
      out.innerHTML = found.map((l) => `<li><span>${esc(l.name)} <span class="muted small">${esc(l.place)}</span></span>
        <button data-add="${esc(JSON.stringify({ key: l.key, name: l.name }))}">Add</button></li>`).join('') || '<li class="muted">No matches.</li>';
    }, 300);
  });
}

// ---- page ----
async function render() {
  const params = new URLSearchParams(location.search);
  const q = params.get('q') || '';
  const type = params.get('type') || 'all';
  const libs = libraries();
  app.innerHTML = `<div class="hero"><h1>Where to find it</h1>
    <p>Search a movie, show or book to see where you can stream, borrow or buy it.</p></div>
    <form id="f"><input type="search" name="q" value="${esc(q)}" placeholder="Try “Fallout” or “Project Hail Mary”" autofocus></form>
    <div class="tabs">${[['all', 'Everything'], ['watch', 'Movies & TV'], ['books', 'Books']].map(([k, l]) =>
      `<button data-type="${k}" class="${k === type ? 'on' : ''}">${l}</button>`).join('')}</div>
    <details class="box"${libs.length ? '' : ' open'}><summary>Your library: ${esc(libs.map((l) => l.name).join(', ') || 'none yet. Add one to see Libby availability')}</summary>
      <div id="libs"></div><p class="muted small">Saved in this browser only.</p></details>
    <div id="results"></div>`;
  const go = (next) => { history.pushState(null, '', `/?${new URLSearchParams(next)}`); render(); };
  $('#f').onsubmit = (e) => { e.preventDefault(); go({ q: e.target.q.value.trim(), type }); };
  app.querySelectorAll('.tabs button').forEach((b) => { b.onclick = () => go({ q, type: b.dataset.type }); });
  libraryEditor($('#libs'), render);
  if (!q) return;

  const results = $('#results');
  results.innerHTML = '<p class="muted">Searching…</p>';
  try {
    const keys = libs.map((l) => l.key).join(',');
    const { watch, books } = await api(`/api/search?q=${encodeURIComponent(q)}&type=${type}&libraries=${encodeURIComponent(keys)}`);
    let html = '';
    if (type !== 'books') {
      html += '<h2>Movies & TV</h2>' + (watch.error ? `<p class="error">${esc(watch.error)}</p>`
        : watch.map((t) => `<div class="card">${cover(t.poster)}<div>
          <h3>${ext(t.url, esc(t.title), '')} <span class="muted small">${t.year ?? ''} · ${t.kind === 'show' ? 'TV' : 'Movie'}</span></h3>
          ${watchLines(t)}${parentsFold(t.kind, t.title, t.year, '')}</div></div>`).join('') || '<p class="muted">No matches.</p>');
    }
    if (type !== 'watch') {
      html += '<h2>Books</h2>' + (books.map((b) => `<div class="card">${cover(b.cover)}<div>
        <h3>${esc(b.title)}</h3><div class="muted small">${esc(b.author)}</div>${bookLines(b)}${parentsFold('book', b.title, null, b.author)}</div></div>`).join('')
        || '<p class="muted">No matches.</p>');
    }
    results.innerHTML = html;
    wireParents(results);
  } catch (e) {
    results.innerHTML = `<p class="error">${esc(e.message)}</p>`;
  }
}

addEventListener('popstate', render);
render();
