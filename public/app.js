const $ = (sel, el = document) => el.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const app = $('#app');
let me = null; // { email, settings: { libraries, services, hoopla }, syncs }

async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(path, {
    method,
    headers: body === undefined ? {} : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || res.statusText);
  return data;
}

// ---- settings: server-side when signed in, localStorage otherwise ----
const stored = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const libraries = () => (me ? me.settings.libraries : stored('wtf.libraries', []));
const hooplaOn = () => (me ? me.settings.hoopla : true);
const myServices = () => new Set(me?.settings.services || []);
const libName = (key) => libraries().find((l) => l.key === key)?.name || key;
const libParams = () => `libraries=${encodeURIComponent(libraries().map((l) => l.key).join(','))}&hoopla=${hooplaOn() ? 1 : 0}`;
async function saveSettings(patch) {
  if (me) me = (await api('/api/settings', { method: 'PUT', body: patch })).user;
  else if (patch.libraries) localStorage.setItem('wtf.libraries', JSON.stringify(patch.libraries));
}

const loginUrl = (path = location.pathname + location.search) => `/__exe.dev/login?redirect=${encodeURIComponent(path)}`;
const loginBox = (why) => `<div class="box"><p>${why}</p><a class="btn primary" href="${loginUrl()}">Log in</a>
  <span class="muted small">&nbsp;Email sign-in through exe.dev. No password.</span></div>`;

function nav() {
  const links = [['/', 'Search'], ['/lists', 'My lists'], ['/settings', 'Settings']];
  $('#nav').innerHTML = links.map(([href, label]) =>
    `<a href="${href}" class="${location.pathname === href ? 'on' : ''}">${label}</a>`).join('')
    + (me ? '' : `<a class="btn primary" href="${loginUrl()}">Log in</a>`);
}

// ---- rendering helpers ----
const line = (label, inner) => `<div class="line"><span class="label">${label}</span>${inner}</div>`;
const cover = (src) => (src ? `<img class="cover" src="${esc(src)}" alt="" loading="lazy">` : '<div class="cover blank"></div>');
const ext = (url, inner, cls = 'chip') => `<a class="${cls}" href="${esc(url)}" target="_blank" rel="noopener">${inner}</a>`;
const num = (p) => parseFloat(String(p).replace(/[^\d.]/g, ''));

function offerChip(o, mine) {
  return ext(o.url, `${o.icon ? `<img src="${esc(o.icon)}" alt="">` : ''}${esc(o.name)}${o.price ? ` <span class="muted">${esc(o.price)}</span>` : ''}`,
    `chip ${mine.has(o.packageId) ? 'mine' : ''}`);
}

function watchLines(t) {
  const mine = myServices();
  const of = (...types) => t.offers.filter((o) => types.includes(o.type));
  const stream = of('FLATRATE').sort((a, b) => mine.has(b.packageId) - mine.has(a.packageId));
  const free = of('FREE', 'ADS');
  const paid = of('RENT', 'BUY');
  let html = '';
  if (stream.length) html += line('Stream', stream.map((o) => offerChip(o, mine)).join(''));
  if (free.length) html += line('Free', free.map((o) => offerChip(o, mine)).join(''));
  if (paid.length) {
    const from = (type) => {
      const prices = paid.filter((o) => o.type === type && o.price).map((o) => num(o.price));
      return prices.length ? `${type === 'RENT' ? 'Rent' : 'Buy'} from $${Math.min(...prices).toFixed(2)}` : '';
    };
    const summary = [from('RENT'), from('BUY')].filter(Boolean).join(' · ') || 'Rent or buy';
    html += line('', `<details><summary>${summary}</summary><div class="line">${paid.map((o) => offerChip(o, mine)).join('')}</div></details>`);
  }
  return html || line('', '<span class="muted small">Not streaming in the US right now.</span>');
}

function watchNow(t) {
  const mine = myServices();
  return t.offers.some((o) => ['FREE', 'ADS'].includes(o.type) || (o.type === 'FLATRATE' && (!mine.size || mine.has(o.packageId))));
}

const FORMAT = { ebook: 'eBook', audiobook: 'Audiobook', comic: 'Comic' };
const wait = (d) => (d == null ? '' : d <= 13 ? ` · ~${d} days` : ` · ~${Math.round(d / 7)} wks`);
function libbyChip(r) {
  return r.available
    ? ext(r.url, `${FORMAT[r.format]} · available`, 'chip ok')
    : ext(r.url, `${FORMAT[r.format]} · ${r.holds ? `${r.holds} hold${r.holds === 1 ? '' : 's'}` : 'checked out'}${wait(r.waitDays)}`, 'chip wait');
}

function bookLines(av) {
  let html = '';
  for (const l of av.libby) {
    html += line(esc(libName(l.key)), l.results.length ? l.results.map(libbyChip).join('')
      : `<span class="muted small">${l.error ? 'Could not check' : 'Not in Libby catalog'}</span>`);
  }
  if (av.hoopla?.length) html += line('Hoopla', av.hoopla.map((r) => ext(r.url, `${FORMAT[r.format]} · instant`, 'chip ok')).join(''));
  if (!libraries().length) html += line('', `<span class="muted small">Add your library to see Libby availability${me ? ' in <a href="/settings">Settings</a>' : ' above'}.</span>`);
  return html || line('', '<span class="muted small">Not found at your library or on Hoopla.</span>');
}

const bookNow = (av) => av.libby.some((l) => l.results.some((r) => r.available)) || av.hoopla?.length > 0;

function watchCard(t, extra = '') {
  return `<div class="card">${cover(t.poster)}<div>
    <h3>${ext(t.url, esc(t.title), '')} <span class="muted small">${t.year ?? ''} · ${t.kind === 'show' ? 'TV' : 'Movie'}</span>${extra}</h3>
    ${watchLines(t)}</div></div>`;
}

// ---- library picker (settings page, and search page when signed out) ----
function libraryEditor(el) {
  let timer;
  const render = () => {
    const libs = libraries();
    el.innerHTML = `<ul class="list">${libs.map((l) => `<li><span>${esc(l.name)} <span class="muted small">${esc(l.key)}</span></span>
      <button data-rm="${esc(l.key)}">Remove</button></li>`).join('') || '<li class="muted">No library yet.</li>'}</ul>
      ${libs.length < 5 ? '<input type="text" class="libq" placeholder="Find your library by city or name" style="margin-top:.6rem"><ul class="list libres"></ul>' : ''}`;
  };
  render();
  el.addEventListener('click', async (e) => {
    const rm = e.target.dataset.rm;
    const add = e.target.closest('[data-add]')?.dataset.add;
    if (rm) await saveSettings({ libraries: libraries().filter((l) => l.key !== rm) });
    if (add) {
      const lib = JSON.parse(add);
      if (!libraries().some((l) => l.key === lib.key)) await saveSettings({ libraries: [...libraries(), lib] });
    }
    if (rm || add) { render(); el.dispatchEvent(new Event('change')); }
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

// ---- pages ----
async function searchPage() {
  const params = new URLSearchParams(location.search);
  const q = params.get('q') || '';
  const type = params.get('type') || 'all';
  app.innerHTML = `<div class="hero"><h1>Where to find it</h1>
    <p>Search a movie, show or book to see where you can stream, borrow or buy it.</p></div>
    <form id="f"><input type="search" name="q" value="${esc(q)}" placeholder="Try “Fallout” or “Project Hail Mary”" autofocus></form>
    <div class="tabs">${[['all', 'Everything'], ['watch', 'Movies & TV'], ['books', 'Books']].map(([k, l]) =>
      `<button data-type="${k}" class="${k === type ? 'on' : ''}">${l}</button>`).join('')}</div>
    ${me ? '' : `<details class="box"><summary>Library: ${esc(libraries().map((l) => l.name).join(', ') || 'none chosen')}</summary><div id="libs"></div></details>`}
    <div id="results"></div>`;
  const go = (next) => { history.pushState(null, '', `/?${new URLSearchParams(next)}`); searchPage(); };
  $('#f').onsubmit = (e) => { e.preventDefault(); go({ q: e.target.q.value.trim(), type }); };
  app.querySelectorAll('.tabs button').forEach((b) => { b.onclick = () => go({ q, type: b.dataset.type }); });
  if ($('#libs')) { libraryEditor($('#libs')); $('#libs').addEventListener('change', () => searchPage()); }
  if (!q) return;
  const results = $('#results');
  results.innerHTML = '<p class="muted">Searching…</p>';
  try {
    const { watch, books } = await api(`/api/search?q=${encodeURIComponent(q)}&type=${type}&${libParams()}`);
    let html = '';
    if (type !== 'books') {
      html += '<h2>Movies & TV</h2>' + (watch.error ? `<p class="error">${esc(watch.error)}</p>`
        : watch.map((t) => watchCard(t)).join('') || '<p class="muted">No matches.</p>');
    }
    if (type !== 'watch') {
      html += '<h2>Books</h2>' + (books.map((b) => `<div class="card">${cover(b.cover)}<div>
        <h3>${esc(b.title)}</h3><div class="muted small">${esc(b.author)}</div>${bookLines(b)}</div></div>`).join('')
        || `<p class="muted">No matches${libraries().length ? '' : ' on Hoopla. Add your library to search Libby'}.</p>`);
    }
    results.innerHTML = html;
  } catch (e) {
    results.innerHTML = `<p class="error">${esc(e.message)}</p>`;
  }
}

async function listsPage() {
  if (!me) { app.innerHTML = `<h1>My lists</h1>${loginBox('Log in to import your Goodreads and JustWatch lists and see where everything on them is available.')}`; return; }
  const { items } = await api('/api/items');
  const books = items.filter((i) => i.kind === 'book');
  const watch = items.filter((i) => i.kind !== 'book');
  if (!items.length) {
    app.innerHTML = '<h1>My lists</h1><div class="box">No lists yet. <a href="/settings#import">Import from Goodreads or JustWatch</a>.</div>';
    return;
  }
  const params = new URLSearchParams(location.search);
  const tab = params.get('tab') || (books.length ? 'books' : 'watch');
  const rows = tab === 'books' ? books : watch;
  app.innerHTML = `<h1>My lists</h1>
    <div class="tabs"><button data-tab="books" class="${tab === 'books' ? 'on' : ''}">Books (${books.length})</button>
    <button data-tab="watch" class="${tab === 'watch' ? 'on' : ''}">Movies & TV (${watch.length})</button></div>
    <div class="row"><label><input type="checkbox" id="now"> Available now only</label><span class="muted small" id="progress"></span></div>
    <div id="rows">${rows.map((i) => `<div class="card" data-id="${esc(i.extId)}">${cover(null)}<div>
      <h3>${i.url ? ext(i.url, esc(i.title), '') : esc(i.title)}
      <span class="muted small">${esc(i.kind === 'book' ? i.author : [i.year, i.kind === 'show' ? 'TV' : 'Movie'].filter(Boolean).join(' · '))}</span>
      ${i.status === 'current' ? `<span class="chip">${i.kind === 'book' ? 'Reading' : 'Watching'}</span>` : ''}</h3>
      <div class="avail"><span class="muted small">Checking…</span></div></div></div>`).join('')}</div>`;
  app.querySelectorAll('[data-tab]').forEach((b) => { b.onclick = () => { history.pushState(null, '', `/lists?tab=${b.dataset.tab}`); listsPage(); }; });
  const now = $('#now');
  const filter = () => app.querySelectorAll('#rows .card').forEach((c) => { c.hidden = now.checked && c.dataset.now !== '1'; });
  now.onchange = filter;
  let done = 0;
  const progress = () => { $('#progress').textContent = done < rows.length ? `Checked ${done} of ${rows.length}…` : ''; };
  const card = (id) => app.querySelector(`#rows .card[data-id="${CSS.escape(id)}"]`);
  const fill = (id, html, isNow, img) => {
    const c = card(id);
    if (!c) return;
    $('.avail', c).innerHTML = html;
    c.dataset.now = isNow ? '1' : '';
    if (img) c.firstElementChild.outerHTML = cover(img);
    done++; progress(); filter();
  };
  progress();
  if (tab === 'watch') {
    for (let i = 0; i < rows.length; i += 50) {
      const ids = rows.slice(i, i + 50).map((r) => r.extId);
      try {
        const { titles } = await api('/api/watch', { method: 'POST', body: { ids } });
        for (const id of ids) {
          const t = titles[id];
          fill(id, t ? watchLines(t) : '<span class="muted small">Not found on JustWatch.</span>', t && watchNow(t), t?.poster);
        }
      } catch (e) { ids.forEach((id) => fill(id, `<span class="error small">${esc(e.message)}</span>`)); }
    }
  } else {
    const queue = [...rows];
    await Promise.all(Array.from({ length: 5 }, async () => {
      while (queue.length) {
        const b = queue.shift();
        try {
          const av = await api(`/api/book?title=${encodeURIComponent(b.title)}&author=${encodeURIComponent(b.author)}&${libParams()}`);
          const img = av.libby.flatMap((l) => l.results)[0]?.cover || av.hoopla?.[0]?.cover;
          fill(b.extId, bookLines(av), bookNow(av), img);
        } catch (e) { fill(b.extId, `<span class="error small">${esc(e.message)}</span>`); }
      }
    }));
  }
}

const ago = (t) => new Date(t * 1000).toLocaleString();

async function settingsPage() {
  if (!me) { app.innerHTML = `<h1>Settings</h1>${loginBox('Log in to save your library and streaming services and import your lists.')}`; return; }
  const sync = (s) => {
    const x = me.syncs.find((y) => y.source === s);
    return x ? `Last import: ${x.count} items, ${ago(x.syncedAt)}.` : 'Not imported yet.';
  };
  app.innerHTML = `<h1>Settings</h1>
    <div class="row muted">Signed in as ${esc(me.email)}
      <form method="post" action="/__exe.dev/logout"><button>Log out</button></form></div>
    <h2>Your libraries</h2><p class="muted small">Libby availability is checked at these libraries (up to 5).</p>
    <div id="libs" class="box"></div>
    <h2>Hoopla</h2>
    <label><input type="checkbox" id="hoopla" ${me.settings.hoopla ? 'checked' : ''}> Show Hoopla books (if your library offers Hoopla)</label>
    <h2>Your streaming services</h2><p class="muted small">These are highlighted and count as “available now”.</p>
    <input type="text" id="svcq" placeholder="Filter services"><div id="svcs" class="services" style="margin-top:.5rem"><span class="muted">Loading…</span></div>
    <h2 id="import">Import your lists</h2>
    <div class="box"><h3>Goodreads</h3>
      <p>Imports your <b>Want to Read</b> and <b>Currently Reading</b> shelves. Re-run any time to refresh.</p>
      <p><b>Bookmarklet:</b> drag <a class="bookmarklet btn" id="bm-goodreads">Where To Find ← Goodreads</a> to your bookmarks bar,
        open goodreads.com while signed in, then click the bookmark.</p>
      <p><b>Or upload your export:</b> on Goodreads open My Books → Import and export → Export library, then choose the file:
        <input type="file" id="grcsv" accept=".csv,text/csv"></p>
      <p class="muted small" id="gr-status">${sync('goodreads')}</p></div>
    <div class="box"><h3>JustWatch</h3>
      <p>Imports your <b>Watchlist</b>. Shows you've started appear as Watching.</p>
      <p>Drag <a class="bookmarklet btn" id="bm-justwatch">Where To Find ← JustWatch</a> to your bookmarks bar,
        open justwatch.com while signed in, then click the bookmark.</p>
      <p class="muted small">${sync('justwatch')}</p></div>
    <h2>Your data</h2>
    <p class="muted small">Stored: your email, settings and imported titles. Nothing is shared.</p>
    <button class="danger" id="del">Delete my account and lists</button>`;

  libraryEditor($('#libs'));
  $('#hoopla').onchange = (e) => saveSettings({ hoopla: e.target.checked });

  for (const name of ['goodreads', 'justwatch']) {
    const code = (await (await fetch(`/bm/${name}.js`)).text()).replaceAll('__APP__', location.origin);
    const a = $(`#bm-${name}`);
    a.href = `javascript:${encodeURIComponent(code)}`;
    a.onclick = (e) => { e.preventDefault(); alert('Drag this button to your bookmarks bar, then click it while on the site.'); };
  }

  $('#grcsv').onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const status = $('#gr-status');
    status.textContent = 'Importing…';
    try {
      const r = await api('/api/import', { method: 'POST', body: { source: 'goodreads-csv', csv: await file.text() } });
      me = r.user;
      status.innerHTML = `Imported ${r.imported} books. <a href="/lists?tab=books">See them</a>.`;
    } catch (err) { status.innerHTML = `<span class="error">${esc(err.message)}</span>`; }
  };

  $('#del').onclick = async () => {
    if (!confirm('Delete your settings and imported lists? This cannot be undone.')) return;
    await api('/api/me', { method: 'DELETE', body: {} });
    me = null;
    location.href = '/';
  };

  const { services } = await api('/api/services');
  const renderServices = () => {
    const mine = myServices();
    const f = $('#svcq').value.trim().toLowerCase();
    $('#svcs').innerHTML = services
      .filter((s) => !f || s.name.toLowerCase().includes(f))
      .sort((a, b) => mine.has(b.id) - mine.has(a.id))
      .map((s) => `<label><input type="checkbox" value="${s.id}" ${mine.has(s.id) ? 'checked' : ''}>
        ${s.icon ? `<img src="${esc(s.icon)}" alt="" loading="lazy">` : ''}${esc(s.name)}</label>`).join('');
  };
  renderServices();
  $('#svcq').oninput = renderServices;
  $('#svcs').onchange = async (e) => {
    const mine = myServices();
    const id = Number(e.target.value);
    if (e.target.checked) mine.add(id); else mine.delete(id);
    await saveSettings({ services: [...mine] });
  };
}

// ---- router ----
const routes = { '/': searchPage, '/lists': listsPage, '/settings': settingsPage };
async function route() {
  nav();
  try { await (routes[location.pathname] || searchPage)(); } catch (e) { app.innerHTML = `<p class="error">${esc(e.message)}</p>`; }
  if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
}
document.addEventListener('click', (e) => {
  const a = e.target.closest('a');
  if (!a || a.origin !== location.origin || !routes[a.pathname] || a.target || e.metaKey || e.ctrlKey || e.shiftKey) return;
  e.preventDefault();
  history.pushState(null, '', a.href);
  route();
});
addEventListener('popstate', route);

me = (await api('/api/me')).user;
route();
