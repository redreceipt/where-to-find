import { test } from 'node:test';
import assert from 'node:assert/strict';
import { goodreadsCsvItems, parseCsv } from '../lib/goodreads.js';

test('parseCsv handles quotes, escaped quotes, commas and newlines', () => {
  const rows = parseCsv('a,"b, c","say ""hi""","multi\nline"\r\n1,2,3,4\n');
  assert.deepEqual(rows, [['a', 'b, c', 'say "hi"', 'multi\nline'], ['1', '2', '3', '4']]);
});

test('goodreadsCsvItems keeps to-read and currently-reading only', () => {
  const csv = '\uFEFFBook Id,Title,Author,ISBN13,Exclusive Shelf\n'
    + '1,"Dune (Dune, #1)",Frank Herbert,"=""9780441013593""",to-read\n'
    + '2,Influence,Robert B. Cialdini,,currently-reading\n'
    + '3,Done Book,Someone,,read\n';
  assert.deepEqual(goodreadsCsvItems(csv), [
    { extId: '1', kind: 'book', title: 'Dune (Dune, #1)', author: 'Frank Herbert', url: 'https://www.goodreads.com/book/show/1', status: 'want' },
    { extId: '2', kind: 'book', title: 'Influence', author: 'Robert B. Cialdini', url: 'https://www.goodreads.com/book/show/2', status: 'current' },
  ]);
});

test('goodreadsCsvItems rejects other CSVs', () => {
  assert.throws(() => goodreadsCsvItems('name,email\na,b\n'), /Not a Goodreads/);
});
