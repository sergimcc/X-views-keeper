// The popup's options.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { fullPost } from './x-page.mjs';
import { check, context, drawn, one, open, openPopup, page, post, requests, set, settle, worker } from './harness.mjs';

const cell = () => page.locator('[data-vk-views]');
const neighbours = () => cell().evaluate((v) => [v.previousElementSibling, v.nextElementSibling]
  .map((el) => el && (el.querySelector('[aria-label]') ?? el).getAttribute('aria-label')));

check('number only, and back', async () => {
  await open({ posts: one(), counts: { 100: 12345 } });
  assert.equal(await cell().locator('svg').isVisible(), true);
  await set({ iconless: true });
  assert.equal(await cell().locator('svg').isVisible(), false);
  assert.deepEqual(await drawn(), { 100: ['12.3K'] });
  await set({ iconless: false });
  assert.equal(await cell().locator('svg').isVisible(), true);
});

check('exact number', async () => {
  await set({ exact: true });
  await open({ posts: one(), counts: { 100: 12345 } });
  assert.deepEqual(await drawn(), { 100: ['12,345'] });
});

check('position', async () => {
  await open({ posts: one(), counts: { 100: 10 } });
  assert.deepEqual(await neighbours(), ['5 like', '1 bookmark']);
  await set({ position: 'end' });
  assert.deepEqual(await neighbours(), ['1 bookmark', null]);
  await set({ position: 'start' });
  assert.deepEqual(await neighbours(), [null, '3 reply']);
  await set({ position: 'grok' }); // an option of version 0.4
  assert.deepEqual(await neighbours(), ['5 like', '1 bookmark']);
  assert.deepEqual(await drawn(), { 100: ['10'] });
});

check('hides posts below the minimum', async () => {
  await open({ posts: one() + post({ id: '200' }), counts: { 100: 999, 200: 1000 } });
  await set({ minViews: 1000 });
  assert.deepEqual(await drawn(), { 100: [], 200: ['1K'] });
  await set({ minViews: 0 });
  assert.deepEqual(await drawn(), { 100: ['999'], 200: ['1K'] });
});

check('a click opens the analytics in a new tab, unless turned off', async () => {
  await open({ posts: one(), counts: { 100: 10 } });
  const opened = context.waitForEvent('page');
  await cell().locator('button').click();
  const tab = await opened;
  await tab.waitForURL('https://x.com/i/status/100/analytics');
  await tab.close();
  assert.equal(page.url(), 'https://x.com/home');

  await set({ openAnalytics: false }); // as saved before 0.9
  requests.length = 0;
  await cell().locator('button').click();
  await settle();
  assert.deepEqual(requests, []);
});

check('engagement rate', async () => {
  await set({ rate: true });
  await open({ posts: one(), data: fullPost({ id: '100', count: 2000, replies: 10, reposts: 15, likes: 25 }) });
  assert.deepEqual(await drawn(), { 100: ['2K · 2.5%'] });
});

check('shows no engagement rate when X does not send the numbers', async () => {
  await set({ rate: true });
  await open({ posts: one(), counts: { 100: 2000 } });
  assert.deepEqual(await drawn(), { 100: ['2K'] });
});

check('views per hour', async () => {
  // An id for a post made some hours ago, built the way X builds them.
  const idFrom = (hours) => String(BigInt(Date.now() - hours * 3600000 - 1288834974657) << 22n);
  const [old, recent] = [idFrom(10), idFrom(0.1)];
  await set({ perHour: true });
  await open({ posts: post({ id: old }) + post({ id: recent }), counts: { [old]: 5000, [recent]: 300 } });
  assert.deepEqual(await drawn(), { [old]: ['5K · 500/h'], [recent]: ['300 · 300/h'] });
});

check('highlights from the chosen number', async () => {
  await open({ posts: one() + post({ id: '200' }), counts: { 100: 999, 200: 1000 } });
  const hot = () => page.locator('[data-vk-hot]').evaluateAll((all) => all.map((el) => el.getAttribute('data-vk-views')));
  assert.deepEqual(await hot(), []);
  await set({ highlight: 1000 });
  assert.deepEqual(await hot(), ['200']);
  await set({ highlight: 0 });
  assert.deepEqual(await hot(), []);
});

check('views of the quoted post, inside its card', async () => {
  const quoted = '<div role="link"><time>2h</time><p>Quoted</p></div>';
  const data = fullPost({ id: '100', count: 10, replies: 0, reposts: 0, likes: 0, quoted: { id: '200', count: 5400 } });
  await open({ posts: one({ quoted }), data });
  const line = page.locator('[role="link"] > [data-vk-quote-views]');
  assert.equal(await line.count(), 0);
  await set({ quoted: true });
  assert.equal(await line.textContent(), '5.4K Views');
  assert.deepEqual(await drawn(), { 100: ['10'] });
  await set({ enabled: false });
  assert.equal(await line.isVisible(), false);
  await set({ enabled: true, quoted: false });
  assert.equal(await line.count(), 0);
});

check('ignores saved settings that make no sense', async () => {
  await set({ minViews: 'lots', position: 7, exact: null, color: 'red;}' });
  await open({ posts: one(), counts: { 100: 12345 } });
  assert.deepEqual(await drawn(), { 100: ['12.3K'] });
});

check('the popup saves its four controls and shows them again', async () => {
  await open({ posts: one(), counts: { 100: 123456 } });
  let popup = await openPopup();
  const tile = (value) => popup.locator(`label:has([value="${value}"])`);
  await tile('#f91880').click();
  await tile('exact').click();
  await tile('end').click();
  await popup.locator('label:has(#viral)').click();
  // Chrome draws less often in a tab behind another one, which is where X is while the popup is a tab too.
  await page.bringToFront();
  await settle();
  assert.deepEqual(await drawn(), { 100: ['123,456'] });
  assert.equal(await cell().locator('svg').isVisible(), false);
  assert.equal((await neighbours())[1], null);
  assert.equal(await page.locator('[data-vk-hot]').count(), 1);
  await popup.close();

  popup = await openPopup();
  await popup.waitForFunction(() => document.querySelector('[value="exact"]').checked);
  const checked = await popup.locator('main input:checked').evaluateAll((all) => all.map((el) => el.dataset.setting ?? (el.id || el.name)));
  assert.deepEqual(checked, ['color', 'style', 'position', 'viral', 'card', 'onHome', 'onProfiles', 'onSearch', 'onReplies']);
  assert.equal(await tile('#f91880').locator('input').isChecked(), true);
  await popup.close();
});

test('the popup keeps the viral number while it is off, and lets you change it', async () => {
  const saved = () => worker.evaluate(() => chrome.storage.local.get('highlight'));
  const popup = await openPopup();
  const viral = popup.locator('label:has(#viral)');
  await popup.locator('summary').click();
  await popup.locator('#viral-from').fill('5000');
  await settle();
  assert.deepEqual(await saved(), {});
  await viral.click();
  await settle();
  assert.deepEqual(await saved(), { highlight: 5000 });
  await viral.click();
  await settle();
  assert.deepEqual(await saved(), { highlight: 0 });
  assert.equal(await popup.locator('#viral-from').inputValue(), '5000');
  await popup.close();
});

test('the popup fits without scrolling', async () => {
  const popup = await openPopup();
  // Chrome's popups are 600px tall at most.
  assert.ok(await popup.evaluate(() => document.body.getBoundingClientRect().height) <= 600);
  await popup.close();
});

test('every popup text exists in every language', () => {
  const read = (file) => readFileSync(new URL(`../extension/${file}`, import.meta.url), 'utf8');
  const load = (lang) => JSON.parse(read(`_locales/${lang}/messages.json`));
  const en = load('en');
  for (const lang of readdirSync(new URL('../extension/_locales', import.meta.url))) {
    assert.deepEqual(Object.keys(load(lang)), Object.keys(en), lang);
    assert.ok(Object.values(load(lang)).every(({ message }) => message), lang);
    assert.ok(load(lang).description.message.length <= 132, lang); // the store's limit
  }
  const used = [...read('popup.html').matchAll(/data-i18n(?:-title)?="(\w+)"/g), ...read('popup.js').matchAll(/\bt\('(\w+)'\)/g)].map((m) => m[1]);
  assert.deepEqual(used.filter((name) => !en[name]), []);
});
