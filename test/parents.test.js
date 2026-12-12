import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseGuide, titleTier, verifyGuide } from '../lib/parents.js';

// Trimmed to the shape of a real CSM review page: JSON-LD graph, a details
// list, and slider slides for the summary and each content category.
const dots = (score) => `<span class="rating__score" role="img"><i class="active"></i>${
  [1, 2, 3, 4, 5].map((n) => `<i class="icon-circle-solid${n <= score ? ' active' : ''}"></i>`).join('')}</span>`;
const slide = (name, teaser, score, detail) => `<li class="slider__slide"><div class="">
  <h3>${name}</h3>
  <div class="rating">${dots(score)}<span class="rating__teaser">\n ${teaser}\n </span></div>
  ${detail ? `<p>${detail}</p>` : ''}
  <div class="content-grid-item-extra"><p class="icon-flag-solid"><strong>Did you know you can flag iffy content?</strong></p></div>
  </div></li>`;

const TV_PAGE = `<html><head><title>Fallout - Parents&#039; Guide &amp; TV Review | Common Sense Media</title>
<script type="application/ld+json">{"@context":"https://schema.org","@graph":[
{"@type":"WebPage","name":"Fallout - Parents' Guide & TV Review"},
{"@type":"TVSeries","name":"Fallout","dateCreated":"2024-01-17","contentRating":"TV-MA","genre":["Drama"],
 "audience":{"@type":"PeopleAudience","suggestedMinAge":"16"},
 "aggregateRating":{"@type":"AggregateRating","ratingValue":"4.0","reviewCount":"22"}},
{"@type":"CriticReview","reviewRating":{"@type":"Rating","ratingValue":"3"},
 "audience":{"@type":"PeopleAudience","typicalAgeRange":"16-18","suggestedMinAge":16}}]}</script></head>
<body><ul>
<li><strong>Premiere date</strong>: <span class="detail--premiere-date">April 12, 2024</span></li>
<li><strong>Genre</strong>: <span class="detail--genre">Drama</span></li>
<li><strong>TV rating</strong>: <span class="detail--tv-rating">TV-MA</span></li>
</ul>
<ul class="slider__slides">
<li class="slider__slide"><h3>Parents Need to Know</h3>
  <div class="paragraph-inline paragraph-formatted">
  <p>Parents need to know that <em>Fallout</em> is an action-adventure series. Violence is frequent and brutal.</p>
  <p>To stay in the loop on more shows like this, you can sign up for weekly emails.</p>
  </div></li>
${slide('Language', 'none', 0, 'Mild name-calling only.')}
${slide('Violence &amp; Scariness', 'a lot', 5, 'Bloody hand-to-hand combat and gory wounds.')}
${slide('Positive Messages', 'a little', 2, 'Family is worth fighting for.')}
${slide('Products &amp; Purchases', 'very little', 1, '')}
${slide('Follow', 'none', 0, 'Based on 22 parent reviews')}
</ul></body></html>`;

test('parseGuide extracts summary, categories, meters and meta', () => {
  const g = parseGuide(TV_PAGE, 'show', 'https://www.commonsensemedia.org/tv-reviews/fallout');
  assert.equal(g.title, 'Fallout');
  assert.equal(g.year, 2024);
  assert.equal(g.rating, 'TV-MA');
  assert.equal(g.genre, 'Drama');
  assert.equal(g.runtime, null);
  // Sign-up prompt paragraph is filtered out of the summary.
  assert.equal(g.summary, 'Parents need to know that Fallout is an action-adventure series. Violence is frequent and brutal.');
  // Fixed order first (Violence before Language even though the page lists
  // Language first), then the rest in page order. The Follow pseudo-category
  // and the detail-less Products slide are dropped.
  assert.deepEqual(g.categories.map((c) => [c.name, c.teaser, c.score]), [
    ['Violence & Scariness', 'a lot', 5],
    ['Language', 'none', 0],
    ['Positive Messages', 'a little', 2],
  ]);
  assert.equal(g.categories[0].detail, 'Bloody hand-to-hand combat and gory wounds.');
});

test('parseGuide never carries CSM age recommendation or star rating', () => {
  const g = parseGuide(TV_PAGE, 'show', 'https://www.commonsensemedia.org/tv-reviews/fallout');
  const json = JSON.stringify(g);
  assert.doesNotMatch(json, /suggestedMinAge|typicalAgeRange|ratingValue|aggregateRating/);
  assert.doesNotMatch(json, /\bage\s*\d|\d+\s*\+/i);
  assert.ok(!json.includes('16'), 'the suggested age value must not appear anywhere');
});

const BOOK_PAGE = `<html><head><title>Project Hail Mary - Parents&#039; Guide &amp; Book Review | Common Sense Media</title>
<script type="application/ld+json">{"@graph":[
{"@type":"Book","name":"Project Hail Mary","datePublished":"2021-05-04","genre":["Science Fiction"],
 "author":[{"@type":"Person","name":"Andy Weir"}]}]}</script></head>
<body><ul>
<li><strong>Author</strong>: <span class="detail--authors">Andy Weir</span></li>
<li><strong>Publication date</strong>: <span class="detail--publication-date">May 4, 2021</span></li>
<li><strong>Number of pages</strong>: <span class="detail--pages">496</span></li>
</ul>
<ul class="slider__slides">
<li class="slider__slide"><h3>Parents Need to Know</h3><p>Parents need to know that Project Hail Mary is a science fiction tale.</p></li>
${slide('Language', 'a lot', 4, 'Strong language throughout.')}
</ul></body></html>`;

test('parseGuide handles book pages: author, pages, publication year', () => {
  const g = parseGuide(BOOK_PAGE, 'book', 'https://www.commonsensemedia.org/book-reviews/project-hail-mary');
  assert.equal(g.title, 'Project Hail Mary');
  assert.equal(g.author, 'Andy Weir');
  assert.equal(g.pages, '496');
  assert.equal(g.year, 2021);
  assert.equal(g.rating, null);
  assert.equal(g.runtime, null);
  assert.deepEqual(g.categories.map((c) => [c.name, c.score]), [['Language', 4]]);
});

test('parseGuide returns null for a page with no guide content', () => {
  assert.equal(parseGuide('<html><title>Search | Common Sense Media</title></html>', 'movie', 'x'), null);
});

test('titleTier: exact beats main-title, different titles rejected', () => {
  assert.equal(titleTier('Fallout', 'Fallout'), 2);
  assert.equal(titleTier('Dune: Part Two', 'Dune: Part Two'), 2);
  assert.equal(titleTier('Dune: Part Two', 'Dune'), 1); // subtitle collision, weaker tier
  assert.equal(titleTier('Dune', 'Dune, Book 1'), 2); // CSM series-book naming
  assert.equal(titleTier('The Midnight Library: A Novel', 'The Midnight Library'), 1);
  assert.equal(titleTier('Fallout', 'Fallout 4'), 0);
  assert.equal(titleTier('Emma', 'Emma Watson'), 0);
});

test('verifyGuide checks title, year window and author surname', () => {
  const dune = { title: 'Dune', year: 2021, author: null };
  assert.equal(verifyGuide(dune, { title: 'Dune', year: 2021 }), true);
  assert.equal(verifyGuide(dune, { title: 'Dune', year: 2022 }), true); // within 1
  assert.equal(verifyGuide(dune, { title: 'Dune', year: 1984 }), false); // wrong version
  assert.equal(verifyGuide(dune, { title: 'Dune: Part Two', year: 2024 }), false);
  const book = { title: 'Project Hail Mary', year: 2021, author: 'Andy Weir' };
  assert.equal(verifyGuide(book, { title: 'Project Hail Mary', author: 'Andy Weir' }), true);
  assert.equal(verifyGuide(book, { title: 'Project Hail Mary', author: 'Weir, Andy' }), true);
  assert.equal(verifyGuide(book, { title: 'Project Hail Mary', author: 'Ernest Cline' }), false);
  assert.equal(verifyGuide(null, { title: 'Dune', year: 2021 }), false);
});
