import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bestByFormat, bookQuery, mainTitle, matches, norm } from '../lib/match.js';

test('mainTitle drops series and subtitles', () => {
  assert.equal(mainTitle('The Three-Body Problem (Remembrance of Earth’s Past, #1)'), 'The Three-Body Problem');
  assert.equal(mainTitle('Shape Up: Stop Running in Circles and Ship Work that Matters'), 'Shape Up');
});

test('norm folds case, accents, punctuation and leading articles', () => {
  assert.equal(norm('The Café & Bar!'), 'cafe and bar');
});

test('bookQuery uses main title and author last name', () => {
  assert.equal(bookQuery('Dune (Dune, #1)', 'Frank Herbert'), 'Dune herbert');
});

test('matches requires same main title and author', () => {
  assert.ok(matches({ title: 'Dune', author: 'Frank Herbert' }, 'Dune (Dune, #1)', 'Frank Herbert'));
  assert.ok(!matches({ title: 'Dune Messiah', author: 'Frank Herbert' }, 'Dune (Dune, #1)', 'Frank Herbert'));
  assert.ok(!matches({ title: 'Dune', author: 'Brian Herbertson' }, 'Dune', 'Frank Herbert'));
});

test('bestByFormat prefers available, then shortest wait', () => {
  const best = bestByFormat([
    { format: 'ebook', available: false, waitDays: 30, holds: 9 },
    { format: 'ebook', available: false, waitDays: 7, holds: 2 },
    { format: 'audiobook', available: false, waitDays: 3, holds: 1 },
    { format: 'audiobook', available: true, waitDays: null, holds: 0 },
  ]);
  assert.deepEqual(best.map((b) => [b.format, b.available, b.waitDays]), [['ebook', false, 7], ['audiobook', true, null]]);
});
