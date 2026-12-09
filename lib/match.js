// Title matching between Goodreads-style titles and library catalogs.

export const norm = (s) => String(s ?? '')
  .toLowerCase()
  .normalize('NFKD')
  .replace(/[\u0300-\u036f]/g, '')
  .replace(/&/g, ' and ')
  .replace(/[^a-z0-9]+/g, ' ')
  .trim()
  .replace(/^(the|a|an) /, '');

// "Dune (Dune, #1)" -> "Dune"; "Shape Up: Stop Running in Circles" -> "Shape Up"
export const mainTitle = (t) => String(t ?? '')
  .replace(/\s*\([^)]*#[^)]*\)\s*$/, '')
  .split(/[:;]/)[0]
  .trim();

export const lastName = (author) => norm(author).split(' ').pop() || '';

export const bookQuery = (title, author) => `${mainTitle(title)} ${lastName(author)}`.trim();

export function matches(candidate, title, author) {
  const a = norm(mainTitle(title));
  const b = norm(mainTitle(candidate.title));
  if (!a || a !== b) return false;
  const last = lastName(author);
  return !last || norm(candidate.author).split(' ').includes(last);
}

// Keep the best result per format: available first, then shortest wait.
export function bestByFormat(results) {
  const best = new Map();
  const score = (r) => (r.available ? 0 : 1e6) + (r.waitDays ?? 9999) * 10 + (r.holds ?? 0);
  for (const r of results) {
    const prev = best.get(r.format);
    if (!prev || score(r) < score(prev)) best.set(r.format, r);
  }
  return [...best.values()];
}
