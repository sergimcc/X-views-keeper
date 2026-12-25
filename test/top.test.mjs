// The fastest growing posts, fading the rest, and bookmarks next to the views.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { check, context, drawn, one, open, openPopup, page, post, set, settle, useLayout, worker } from './harness.mjs';

const idFrom = (hours) => String(BigInt(Math.round(Date.now() - hours * 3600000 - 1288834974657)) << 22n);
const faded = () => page.locator('[data-vk-dim]').evaluateAll((all) => all.map((el) => el.dataset.post));

/** The popup as it opens over the X tab. Here it is a tab itself, so it is told which one is behind it. */
async function popupOverX() {
  const tab = await worker.evaluate(async () => {
    for (const { id } of await chrome.tabs.query({})) {
      if (await chrome.tabs.sendMessage(id, 'ping').catch(() => null)) return id;
    }
  });
  await context.addInitScript((id) => {
    if (location.protocol === 'chrome-extension:') chrome.tabs.query = async () => [{ id, url: 'https://x.com/home' }];
  }, tab);
  return openPopup();
}

check('lists the fastest growing posts of this tab, not the biggest', async () => {
  const [old, fresh, slow] = [idFrom(100), idFrom(2), idFrom(10)];
  await open({
    posts: post({ id: old, user: 'old' }) + post({ id: fresh, user: 'fresh' }) + post({ id: slow, user: 'slow' }),
    counts: { [old]: 100000, [fresh]: 50100, [slow]: 100, [idFrom(1)]: 9999999 }, // the last one never went by
  });
  const popup = await popupOverX();
  await popup.locator('#top').click();
  const rows = popup.locator('#top-list a');
  assert.deepEqual(await rows.locator('strong').allTextContents(), ['25K/h', '1K/h', '10/h']);
  assert.match(await rows.first().textContent(), /@fresh/);
  assert.equal(await rows.first().getAttribute('href'), `https://x.com/i/status/${fresh}`);
  assert.equal(await popup.locator('main').isVisible(), false);
  // Nothing is left on the page or saved.
  assert.equal(await page.evaluate(() => document.documentElement.dataset.vkTop), undefined);
  assert.doesNotMatch(await worker.evaluate(async () => JSON.stringify(await chrome.storage.local.get(null))), /fresh/);
  await popup.locator('#top').click();
  assert.equal(await popup.locator('main').isVisible(), true);
  await popup.close();
});

test("shows a post's text as text, whatever it says", async () => {
  useLayout('testid');
  const id = idFrom(2);
  await open({ posts: post({ id }).replace(`Post ${id}`, '&lt;img src=x onerror=alert(1)&gt; hi'), counts: { [id]: 10 } });
  const popup = await popupOverX();
  await popup.locator('#top').click();
  assert.match(await popup.locator('#top-list a').textContent(), /<img src=x onerror=alert\(1\)> hi/);
  assert.equal(await popup.locator('#top-list img').count(), 0);
  await popup.close();
});

test('says what to do when no post went by yet', async () => {
  useLayout('testid');
  await open({ posts: '' });
  const popup = await popupOverX();
  await popup.locator('#top').click();
  assert.equal(await popup.locator('#top-list a').count(), 0);
  assert.match(await popup.locator('#top-list').textContent(), /Scroll through X/);
  await popup.close();
});

check('fades posts below the viral number, in timelines only', async () => {
  const posts = post({ id: '100' }) + post({ id: '200' }) + post({ id: '300' });
  const counts = { 100: 500, 200: 5000 };
  await set({ dimBelow: 1000 });
  await open({ posts, counts });
  assert.deepEqual(await faded(), ['100']); // 300 has no count, so it is left alone
  assert.equal(await page.locator('[data-vk-dim]').evaluate((el) => getComputedStyle(el).opacity < 1), true);
  await set({ enabled: false });
  await page.waitForTimeout(300);
  assert.equal(await page.locator('[data-vk-dim]').evaluate((el) => getComputedStyle(el).opacity), '1');
  await set({ enabled: true, dimBelow: 0 });
  assert.deepEqual(await faded(), []);
  await set({ dimBelow: 1000 });
  await open({ posts, counts, path: '/ana/status/200' });
  assert.deepEqual(await faded(), []);
});

check('shows bookmarks with their icon when asked', async () => {
  const data = { rest_id: '100', views: { count: '2000' }, counts: { bookmark_count: 1830 } };
  await open({ posts: one(), data });
  assert.deepEqual(await drawn(), { 100: ['2K'] });
  await set({ bookmarks: true });
  assert.deepEqual(await drawn(), { 100: ['2K · 1.8K'] });
  assert.equal(await page.locator('[data-vk-more] svg').count(), 1);
});

test('the popup switches fading and bookmarks, with the same viral number', async () => {
  const popup = await openPopup();
  await popup.locator('summary').click();
  await popup.locator('label:has(#dim)').click();
  await popup.locator('label:has([data-setting="bookmarks"])').click();
  await popup.locator('#viral-from').fill('5000');
  await settle();
  const saved = await worker.evaluate(() => chrome.storage.local.get(['dimBelow', 'bookmarks', 'highlight']));
  assert.deepEqual(saved, { dimBelow: 5000, bookmarks: true });
  await popup.close();
});

test('reuses its number formatters and reads colours at most once a second', async () => {
  useLayout('testid');
  await page.addInitScript(() => {
    window.made = window.looked = 0;
    Intl.NumberFormat = new Proxy(Intl.NumberFormat, { construct: (type, args) => { window.made++; return new type(...args); } });
    const read = window.getComputedStyle;
    window.getComputedStyle = (el, ...rest) => { if (el === document.body) window.looked++; return read.call(window, el, ...rest); };
  });
  await set({ rate: true, perHour: true });
  const ids = Array.from({ length: 60 }, (_, i) => String(1000 + i));
  await open({ posts: post({ id: ids[0] }), counts: Object.fromEntries(ids.map((id) => [id, 5000])) });
  const before = await page.evaluate(() => window.looked);
  const started = Date.now();
  await page.evaluate(async (all) => {
    for (const html of all) {
      document.querySelector('main').insertAdjacentHTML('beforeend', html);
      await new Promise(requestAnimationFrame);
    }
  }, ids.slice(1).map((id) => post({ id })));
  await settle();
  assert.equal(await page.locator('[data-vk-views]').count(), 60);
  const { made, looked } = await page.evaluate(() => ({ made: window.made, looked: window.looked }));
  assert.ok(made > 0 && made <= 6, `${made} formatters`);
  assert.ok(looked - before <= 3 + (Date.now() - started) / 1000, `${looked - before} looks for 59 new posts`);
});
