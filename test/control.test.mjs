// Where views are shown, what a click does, hiding Grok, and moving the settings to another browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { check, context, drawn, one, open, openPopup, page, set, settle, useLayout, worker } from './harness.mjs';

const all = () => worker.evaluate(() => chrome.storage.local.get(null));

check('shows views only on the kinds of page chosen', async () => {
  const where = { onHome: ['/home'], onProfiles: ['/ana', '/ana/media'], onSearch: ['/search?q=x', '/explore'], onReplies: ['/ana/status/999'] };
  const always = ['/i/bookmarks', '/notifications', '/ana/lists'];
  await set({ onHome: false, onProfiles: false, onSearch: false, onReplies: false });
  for (const path of Object.values(where).flat()) {
    await open({ posts: one(), counts: { 100: 2000 }, path });
    assert.deepEqual(await drawn(), { 100: [] }, path);
  }
  for (const path of always) {
    await open({ posts: one(), counts: { 100: 2000 }, path });
    assert.deepEqual(await drawn(), { 100: ['2K'] }, path);
  }
  for (const [name, paths] of Object.entries(where)) {
    await open({ posts: one(), counts: { 100: 2000 }, path: paths[0] });
    await set({ [name]: true });
    assert.deepEqual(await drawn(), { 100: ['2K'] }, name);
    await set({ [name]: false });
    assert.deepEqual(await drawn(), { 100: [] }, name);
  }
});

check("hides X's Grok buttons on posts, and nothing else", async () => {
  const native = '<div class="cell"><button aria-label="Acciones de Grok"><svg></svg></button></div>';
  const quoted = '<button id="follow" aria-label="Follow @grok">Follow</button><p id="words">grok said</p>';
  await open({ posts: one({ native, quoted }), counts: { 100: 2000 } });
  const grok = page.locator('.cell');
  assert.equal(await grok.evaluate((el) => getComputedStyle(el).display), 'block');
  await set({ hideGrok: true });
  assert.equal(await grok.evaluate((el) => getComputedStyle(el).display), 'none');
  assert.equal(await page.locator('#follow').isVisible() && await page.locator('#words').isVisible(), true);
  assert.deepEqual(await drawn(), { 100: ['2K'] });
  await set({ enabled: false });
  assert.equal(await grok.evaluate((el) => getComputedStyle(el).display), 'block');
});

check('a click can copy the data of the post', async () => {
  await page.addInitScript(() => { navigator.clipboard.writeText = async (text) => { window.copied = text; }; });
  await set({ click: 'copy' });
  const id = String(BigInt(Date.now() - 10 * 3600000 - 1288834974657) << 22n);
  const data = { rest_id: id, views: { count: '20000' }, counts: { reply_count: 100, retweet_count: 400, favorite_count: 500 } };
  await open({ posts: one({ id }), data });
  const pages = context.pages().length;
  await page.locator('[data-vk-views] button').click();
  await page.locator('[data-vk-copied]').waitFor();
  assert.equal(await page.evaluate(() => window.copied), `@ana · 20,000 Views · 5% · 2K/h\nhttps://x.com/ana/status/${id}`);
  assert.equal(context.pages().length, pages);
  await page.waitForTimeout(1700);
  assert.equal(await page.locator('[data-vk-copied]').count(), 0);
});

test('the popup chooses what a click does and where views are shown', async () => {
  const popup = await openPopup();
  await popup.locator('summary').click();
  await popup.locator('select').selectOption('copy');
  await popup.locator('label:has([data-setting="onSearch"])').click();
  await settle();
  assert.deepEqual(await all(), { click: 'copy', onSearch: false });
  await popup.close();
});

test('settings survive a trip through a file, and a wrong file changes nothing', async () => {
  useLayout('testid');
  await set({ color: '#f91880', exact: true, highlight: 5000, viralFrom: 5000, click: 'none', health: 'ok' });
  let popup = await openPopup();
  await popup.locator('summary').click();
  const [download] = await Promise.all([popup.waitForEvent('download'), popup.locator('#export').click()]);
  assert.equal(download.suggestedFilename(), 'viewkeeper.json');
  const text = readFileSync(await download.path(), 'utf8');
  assert.doesNotMatch(text, /health|look/);
  await popup.close();

  await worker.evaluate(() => chrome.storage.local.clear());
  popup = await openPopup();
  await popup.locator('summary').click();
  const choose = (content) => popup.locator('#file').setInputFiles({ name: 'x.json', mimeType: 'application/json', buffer: Buffer.from(content) });
  for (const wrong of ['not json', '[]', 'null', '{"color":"#000000"}']) {
    await choose(wrong);
    await popup.getByText('Wrong file').waitFor();
    assert.deepEqual(await all(), {}, wrong);
  }
  await choose(text);
  await popup.getByText('Done').waitFor();
  const now = await all();
  assert.deepEqual([now.color, now.exact, now.highlight, now.viralFrom, now.click], ['#f91880', true, 5000, 5000, 'none']);
  assert.equal(await popup.locator('#viral-from').inputValue(), '5000');
  await choose('{"viewkeeper":1,"color":"javascript:x","position":"grok","minViews":-3,"exact":"yes","extra":1,"rate":true}');
  await settle();
  const after = await all();
  assert.equal(after.rate, true);
  assert.deepEqual([after.color, after.position, after.minViews, after.exact, after.extra], ['#f91880', 'like', 0, true, undefined]);
  await popup.close();
});
