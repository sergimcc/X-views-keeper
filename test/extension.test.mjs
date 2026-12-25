// What ViewKeeper does out of the box, and how it copes with X's layouts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { timeline } from './x-page.mjs';
import { badge, check, drawn, load, one, open, openPopup, page, post, requests, respondWith, settle, useLayout } from './harness.mjs';

const API = 'https://x.com/i/api/graphql/abc/HomeTimeline';

for (const via of ['fetch', 'xhr-text', 'xhr-json']) {
  check(`shows views received by ${via}`, async () => {
    await open({ posts: one() + post({ id: '200' }), counts: { 100: 12345, 200: 1250000 }, via });
    assert.deepEqual(await drawn(), { 100: ['12.3K'], 200: ['1.2M'] });
  });
}

check('places views right after the like button', async () => {
  await open({ posts: one(), counts: { 100: 10 } });
  const previous = await page.locator('[data-vk-views]').evaluate((v) => v.previousElementSibling.getAttribute('aria-label') ?? v.previousElementSibling.querySelector('button').getAttribute('aria-label'));
  assert.equal(previous, '5 like');
});

check('shows the exact number on hover', async () => {
  await open({ posts: one(), counts: { 100: 12345 } });
  await page.locator('[data-vk-views]').hover();
  assert.equal(await page.locator('[data-vk-card] b').textContent(), '12,345 Views');
});

check('formats numbers in the language of the page', async () => {
  await open({ posts: one(), counts: { 100: 12345 }, lang: 'es' });
  assert.match((await drawn())[100][0], /^12,3\smil$/);
});

check('draws nothing when X sends no count, and 0 when it sends 0', async () => {
  await open({ posts: one() + post({ id: '200' }), counts: { 100: null, 200: 0 } });
  assert.deepEqual(await drawn(), { 100: [], 200: ['0'] });
});

check('draws posts that are added while scrolling', async () => {
  await open({ posts: one(), counts: { 100: 10, 200: 20 } });
  await page.evaluate((h) => document.querySelector('main').insertAdjacentHTML('beforeend', h), post({ id: '200' }));
  await settle();
  assert.deepEqual(await drawn(), { 100: ['10'], 200: ['20'] });
});

check('updates a count without duplicating the button', async () => {
  await open({ posts: one(), counts: { 100: 10 } });
  respondWith({ 100: 25 });
  await load();
  assert.deepEqual(await drawn(), { 100: ['25'] });
});

check('follows the post when X reuses the element for another one', async () => {
  await open({ posts: one(), counts: { 100: 10, 200: 20 } });
  await page.evaluate(() => {
    document.querySelector('article a').setAttribute('href', '/bea/status/200');
    document.querySelector('main').append(document.createElement('i'));
  });
  await settle();
  assert.deepEqual(await drawn(), { 100: ['20'] });
});

check('uses the outer post, not the quoted one', async () => {
  const quoted = '<div role="link"><a href="/bea/status/200">2h</a></div>';
  await open({ posts: one({ quoted }), counts: { 100: 10, 200: 999 } });
  assert.deepEqual(await drawn(), { 100: ['10'] });
});

check('leaves the main post alone on its own page, but not the replies', async () => {
  await open({ posts: one() + post({ id: '200' }), counts: { 100: 10, 200: 20 }, path: '/ana/status/100' });
  assert.deepEqual(await drawn(), { 100: [], 200: ['20'] });
});

check('does not duplicate views X still shows', async () => {
  const native = '<div><a href="/ana/status/100/analytics" aria-label="10 views">10</a></div>';
  await open({ posts: one({ native }), counts: { 100: 10 } });
  assert.deepEqual(await drawn(), { 100: [] });
});

check('makes no requests of its own', async () => {
  await open({ posts: one(), counts: { 100: 10 } });
  assert.deepEqual(requests, ['https://x.com/home', API]);
});

check('the popup switch hides and shows views without a reload', async () => {
  await open({ posts: one(), counts: { 100: 10 } });
  const manager = await openPopup();
  const views = page.locator('[data-vk-views]');
  assert.equal(await views.isVisible(), true);
  await manager.locator('header .switch').click();
  await views.waitFor({ state: 'hidden' });
  await manager.locator('header .switch').click();
  await views.waitFor({ state: 'visible' });
  await manager.close();
});

check('uses counts embedded in the first page load', async () => {
  const head = `<script>window.__INITIAL_STATE__ = ${JSON.stringify(timeline({ 100: 10 }))}</script>`;
  await open({ posts: one(), head });
  await settle();
  assert.deepEqual(await drawn(), { 100: ['10'] });
});

check('recognises views X still shows in other languages', async () => {
  const native = '<div><button aria-label="10 visualizaciones">10</button></div>';
  await open({ posts: one({ native }), counts: { 100: 10 }, lang: 'es' });
  assert.deepEqual(await drawn(), { 100: [] });
});

check('translates the views label', async () => {
  await open({ posts: one() + post({ id: '200' }), counts: { 100: 12345, 200: 1 }, lang: 'es' });
  const titles = await page.locator('[data-vk-views] button').evaluateAll((all) => all.map((b) => b.getAttribute('aria-label')));
  assert.deepEqual(titles, ['12.345 visualizaciones', '1 visualización']);
});

check('copies another button when reply shows no number', async () => {
  await open({ posts: one({ replies: '' }), counts: { 100: 10 } });
  assert.deepEqual(await drawn(), { 100: ['10'] });
});

check("replaces X's analytics button when it has no number, unless views are off", async () => {
  const native = '<div id="own"><a href="/ana/status/100/analytics"><svg></svg></a></div>';
  await open({ posts: one({ native }), counts: { 100: 10 } });
  assert.deepEqual(await drawn(), { 100: ['10'] });
  const display = () => page.locator('#own').evaluate((el) => getComputedStyle(el).display);
  assert.equal(await display(), 'none');
  await page.evaluate(() => document.documentElement.setAttribute('data-vk-off', ''));
  assert.equal(await display(), 'block');
});

check('notices when only the link of a post changes', async () => {
  await open({ posts: one(), counts: { 100: 10, 200: 20 } });
  await page.evaluate(() => document.querySelector('article a').setAttribute('href', '/bea/status/200'));
  await settle();
  assert.deepEqual(await drawn(), { 100: ['20'] });
});

check('only looks at the post that changed', async () => {
  const ids = Array.from({ length: 200 }, (_, i) => String(1000 + i));
  await open({ posts: ids.map((id) => post({ id })).join(''), counts: Object.fromEntries([...ids, '100'].map((id) => [id, 5])) });
  const touched = await page.evaluate(async (h) => {
    const seen = new Set();
    const original = Element.prototype.querySelectorAll;
    Element.prototype.querySelectorAll = function (s) {
      const post = this.closest('article');
      if (post) seen.add(post.dataset.post);
      return original.call(this, s);
    };
    document.querySelector('main').insertAdjacentHTML('beforeend', h);
    await new Promise((r) => setTimeout(r, 250));
    return [...seen];
  }, one());
  assert.deepEqual(touched, ['100']);
});

test('finds the bar by its shape when X renames everything', async () => {
  useLayout('renamed');
  await open({ posts: one(), counts: { 100: 12345 } });
  assert.deepEqual(await drawn(), { 100: ['12.3K'] });
});

test("falls back to React's data when no response was seen", async () => {
  useLayout('testid');
  await open({ posts: one() });
  await page.evaluate(() => {
    const el = document.querySelector('article');
    el.__reactFiber$x = { memoizedProps: {}, return: { memoizedProps: { tweet: { id_str: '100', views: { count: '77' } } } } };
    el.append(document.createElement('i'));
  });
  await settle();
  assert.deepEqual(await drawn(), { 100: ['77'] });
});

test('warns in the popup when it stops working, and clears the warning when it works again', async () => {
  useLayout('engagement');
  const ids = ['1', '2', '3', '4', '5'];
  const counts = Object.fromEntries(ids.map((id) => [id, 5]));
  const noBar = ids.map((id) => `<article><a href="/ana/status/${id}">1h</a></article>`).join('');
  const popup = await openPopup();
  const warning = popup.locator('#warning');
  const health = () => page.evaluate(() => document.documentElement.dataset.vkHealth);
  const until = (value) => page.waitForFunction((v) => document.documentElement.dataset.vkHealth === v, value, { timeout: 12000 });

  await open({ posts: noBar });
  assert.equal(await health(), undefined, 'no warning before it has had time to work');
  await until('no-data');
  await warning.getByText("isn't sending").waitFor();

  await open({ posts: noBar, counts });
  await until('no-markup');
  await warning.getByText('has changed').waitFor();
  assert.equal(await badge(), '!');

  await open({ posts: ids.map((id) => post({ id })).join(''), counts });
  await until('ok');
  await warning.waitFor({ state: 'hidden' });
  assert.equal(await badge(), '');
  await popup.close();
});
