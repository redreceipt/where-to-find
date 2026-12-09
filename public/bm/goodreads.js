(async () => {
  /* Where To Find bookmarklet: run on goodreads.com while signed in. Reads your Want to Read and
     Currently Reading shelves and hands them to Where To Find. Nothing else is read or sent. */
  const APP = '__APP__';
  if (!/(^|\.)goodreads\.com$/.test(location.hostname)) {
    alert('Where To Find: open goodreads.com, sign in, then click this bookmark again.');
    return;
  }
  const link = document.querySelector('a[href*="/user/show/"]');
  const user = link && (link.getAttribute('href').match(/\/user\/show\/(\d+)/) || [])[1];
  if (!user) { alert('Where To Find: sign in to Goodreads first.'); return; }
  const win = window.open(APP + '/import', 'wtf_import');
  const items = [];
  try {
    for (const [shelf, status] of [['currently-reading', 'current'], ['to-read', 'want']]) {
      for (let page = 1; page <= 50; page++) {
        const res = await fetch(`/review/list/${user}?shelf=${shelf}&per_page=100&print=true&page=${page}`, { credentials: 'include' });
        const doc = new DOMParser().parseFromString(await res.text(), 'text/html');
        const rows = [...doc.querySelectorAll('tr.bookalike')];
        for (const row of rows) {
          const a = row.querySelector('td.field.title a');
          const id = a && (a.getAttribute('href').match(/\/book\/show\/(\d+)/) || [])[1];
          if (!id) continue;
          const cell = row.querySelector('td.field.author .value');
          let author = (cell ? cell.textContent : '').replace(/\*/g, '').replace(/\s+/g, ' ').trim();
          if (author.includes(',')) { const [last, first] = author.split(','); author = `${first.trim()} ${last.trim()}`; }
          items.push({
            extId: id, kind: 'book', status, author,
            title: a.textContent.replace(/\s+/g, ' ').trim(),
            url: 'https://www.goodreads.com/book/show/' + id,
          });
        }
        if (rows.length < 100) break;
      }
    }
  } catch (e) {
    if (win) win.close();
    alert('Where To Find: ' + e.message);
    return;
  }
  const msg = { type: 'wtf-import', source: 'goodreads', items };
  let tries = 0;
  const timer = setInterval(() => {
    if (!win || win.closed || ++tries > 120) return clearInterval(timer);
    win.postMessage(msg, APP);
  }, 500);
  addEventListener('message', (e) => { if (e.origin === APP && e.data === 'wtf-ack') clearInterval(timer); });
})();
