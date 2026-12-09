// Goodreads "Export Library" CSV -> import items.

export function parseCsv(text) {
  const rows = [];
  let row = [], field = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); rows.push(row); row = []; field = '';
    } else field += c;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.some((f) => f !== ''));
}

const STATUS = { 'to-read': 'want', 'currently-reading': 'current' };

export function goodreadsCsvItems(text) {
  const rows = parseCsv(String(text).replace(/^\uFEFF/, ''));
  const header = rows.shift() || [];
  const col = (name) => header.indexOf(name);
  const [id, title, author, shelf] = ['Book Id', 'Title', 'Author', 'Exclusive Shelf'].map(col);
  if (id < 0 || title < 0 || shelf < 0) {
    throw new Error('Not a Goodreads library export: expected Book Id, Title and Exclusive Shelf columns.');
  }
  return rows
    .filter((r) => STATUS[r[shelf]] && /^\d+$/.test(r[id]))
    .map((r) => ({
      extId: r[id],
      kind: 'book',
      title: r[title],
      author: author >= 0 ? r[author] : '',
      url: `https://www.goodreads.com/book/show/${r[id]}`,
      status: STATUS[r[shelf]],
    }));
}
