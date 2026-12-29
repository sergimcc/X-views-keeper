// Mistakes found by using every feature the way a person would.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { badge, check, drawn, load, one, open, openPopup, page, post, respondWith, set, settle, useLayout, worker } from './harness.mjs';

const card = () => page.locator('[data-vk-card]');
const cell = () => page.locator('[data-vk-views]');
const saved = (names) => worker.evaluate((n) => chrome.storage.local.get(n), names);

check('the details go away with their post', async () => {
  await open({ posts: one(), counts: { 100: 1000 } });
  await cell().hover();
  await card().waitFor();
  await page.evaluate(() => document.querySelector('article').remove());
  await settle();
  assert.equal(await card().count(), 0);
});

check('the details also open from the keyboard', async () => {
  await open({ posts: one(), counts: { 100: 1000 } });
  while (!(await cell().evaluate((el) => el.contains(document.activeElement)))) await page.keyboard.press('Tab');
  assert.match(await card().textContent(), /1,000 Views/);
  await page.keyboard.press('Tab');
  assert.equal(await card().count(), 0);
});

test('posts too old to have views are not taken for a failure', async () => {
  useLayout('testid');
  const ids = ['1', '2', '3', '4', '5'];
  const posts = ids.map((id) => post({ id })).join('');
  const none = Object.fromEntries(ids.map((id) => [id, null]));
  await open({ posts, counts: none, path: '/ana' });
  await page.waitForTimeout(8300);
  assert.equal(await page.evaluate(() => document.documentElement.dataset.vkHealth), undefined);
  // But not finding any number at all is.
  await open({ posts, data: ids.map((id) => ({ rest_id: id, legacy: { full_text: 'x' } })) });
  await page.waitForFunction(() => document.documentElement.dataset.vkHealth === 'no-data', null, { timeout: 12000 });
});

test('leaves out the extra figures that do not fit, and brings them back when they do', async () => {
  useLayout('testid');
  await page.setViewportSize({ width: 700, height: 400 });
  await set({ rate: true, perHour: true, bookmarks: true });
  const id = String(BigInt(Date.now() - 10 * 3600000 - 1288834974657) << 22n);
  const data = { rest_id: id, views: { count: '1250000' }, counts: { reply_count: 1, retweet_count: 1, favorite_count: 62498, bookmark_count: 1830 } };
  const head = '<style>[role=group] { display: flex } button { display: flex; white-space: nowrap } button div { display: flex }</style>';
  await open({ posts: post({ id }), data, head });
  const shown = () => page.evaluate(() => document.querySelector('[data-vk-number]').innerText.replace(/\s+/g, ' ').trim());
  const fits = () => page.evaluate(() => { const bar = document.querySelector('[role=group]'); return bar.scrollWidth <= bar.clientWidth + 1; });
  assert.equal(await shown(), '1.2M · 5% · 125K/h · 1.8K');
  await page.setViewportSize({ width: 360, height: 400 });
  await page.waitForTimeout(400);
  assert.equal(await fits(), true);
  assert.match(await shown(), /^1\.2M/);
  assert.doesNotMatch(await shown(), /1\.8K/);
  await page.setViewportSize({ width: 700, height: 400 });
  await page.waitForTimeout(400);
  assert.equal(await shown(), '1.2M · 5% · 125K/h · 1.8K');
});

test('the icon says when views are off', async () => {
  await set({ enabled: false });
  assert.equal(await badge(), 'OFF');
  await set({ health: 'no-data' });
  assert.equal(await badge(), 'OFF');
  await set({ enabled: true });
  assert.equal(await badge(), '!');
  await set({ health: 'ok' });
  assert.equal(await badge(), '');
});

test('the popup shows the numbers it understood, and changes made elsewhere', async () => {
  const popup = await openPopup();
  await popup.locator('summary').click();
  const from = popup.locator('#viral-from');
  const min = popup.locator('[data-setting="minViews"]');
  await from.fill('');
  await min.fill('-5');
  await from.focus();
  assert.equal(await min.inputValue(), '');
  await min.focus();
  assert.equal(await from.inputValue(), '100000');
  await set({ color: '#f91880', position: 'end' });
  assert.equal(await popup.locator('[name="color"]:checked').getAttribute('value'), '#f91880');
  assert.equal(await popup.locator('[name="position"]:checked').getAttribute('value'), 'end');
  await popup.close();
});

test('settings saved by every earlier version still work', async () => {
  useLayout('testid');
  for (const [old, expected] of [
    [{ enabled: true, position: 'grok', highlight: 0 }, '12.3K'], // 0.3 and 0.4
    [{ exact: true, minViews: 100, color: 'auto' }, '12,345'], // 0.5
    [{ exact: 'yes', minViews: null, color: 'red', position: 7, viralFrom: 'x' }, '12.3K'], // damaged
  ]) {
    await worker.evaluate(() => chrome.storage.local.clear());
    await set(old);
    await open({ posts: one(), counts: { 100: 12345 } });
    assert.deepEqual(await drawn(), { 100: [expected] }, JSON.stringify(old));
    const popup = await openPopup();
    await popup.waitForTimeout(100);
    assert.equal(await popup.locator('[name="position"]:checked').count(), 1);
    await popup.close();
  }
});

test('any mix of options draws exactly one button per post, without errors', async () => {
  useLayout('testid');
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const id = '1800000000000000000';
  const data = [{ rest_id: id, views: { count: '2000' }, counts: { reply_count: 1, retweet_count: 1, favorite_count: 1, bookmark_count: 3 } }];
  await open({ posts: post({ id }), data });
  const names = ['iconless', 'exact', 'rate', 'perHour', 'quoted', 'card', 'bookmarks', 'hideGrok'];
  // The page is told directly, as toggle.js does, to go through all 768 mixes quickly.
  const wrong = await page.evaluate(async (all) => {
    const bad = [];
    for (const position of ['start', 'like', 'end']) {
      for (let mix = 0; mix < 2 ** all.length; mix++) {
        const settings = { position, ...Object.fromEntries(all.map((name, i) => [name, Boolean(mix & (2 ** i))])) };
        document.documentElement.dataset.vkSettings = JSON.stringify(settings);
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
        const cells = document.querySelectorAll('[data-vk-views]');
        const text = cells[0]?.textContent ?? '';
        const right = cells.length === 1 && text.includes(settings.exact ? '2,000' : '2K') && text.includes('%') === settings.rate &&
          text.includes('/h') === settings.perHour && (cells[0].querySelector('[data-vk-no-icon]') !== null) === settings.iconless;
        if (!right) bad.push(JSON.stringify(settings) + ' ' + cells.length + ' ' + text);
      }
    }
    return bad;
  }, names);
  assert.deepEqual(wrong.slice(0, 3), []);
  assert.deepEqual(errors, []);
});

test('a count that changes under the pointer changes in the details too', async () => {
  useLayout('testid');
  await open({ posts: one(), counts: { 100: 1000 } });
  await cell().hover();
  await card().waitFor();
  respondWith({ 100: 3000 });
  await load();
  await page.waitForTimeout(400);
  assert.deepEqual(await card().locator('b').allTextContents(), ['3,000 Views']);
  assert.deepEqual(await saved('health'), { health: 'ok' });
});

check('the number is level with the counts of X, with and without the icon', async () => {
  // The part of X's own styles that sets the heights: the icon is taller than the line of text.
  const head = `<style>[role=group] { display: flex } button { all: unset; display: flex; align-items: center; font-size: 13px; line-height: 16px }
    button > div { display: flex; align-items: center } button > div > div, button > span { display: inline-flex } svg { width: 18.75px; height: 18.75px }</style>`;
  await open({ posts: one(), counts: { 100: 12345 }, head });
  const gap = () => page.evaluate(() => {
    const middle = (el) => { const range = document.createRange(); range.selectNodeContents(el); const { top, height } = range.getBoundingClientRect(); return top + height / 2; };
    const theirs = document.querySelector('.x-animated-count-visual, [data-testid="app-text-transition-container"] span span');
    return Math.abs(middle(document.querySelector('[data-vk-number]')) - middle(theirs));
  });
  for (const iconless of [false, true]) {
    for (const position of ['start', 'like', 'end']) {
      await set({ iconless, position });
      assert.ok(await gap() < 0.1, `${iconless} ${position}: ${await gap()}px`);
    }
  }
});

check('one hover background wraps the icon and the number evenly, and the icon is centred', async () => {
  // X's newer button draws its own hover background, and its icon can be smaller than the box around it.
  const head = `<style>[role=group] { display: flex; gap: 40px; padding: 40px } button { all: unset; position: relative; display: flex; align-items: center; font-size: 13px; line-height: 16px }
    button::before { content: ""; position: absolute; inset: -8px; background: rgb(29 155 240 / .1) }
    button > div { display: flex; align-items: center } button > div > div, button > span { display: inline-flex }
    button > div > div:first-child, button > span:first-child { min-height: 20px }
    svg { width: 18px; height: 18px; box-sizing: border-box; padding: 0 3px 4px 0 }</style>`;
  await open({ posts: one(), counts: { 100: 12345 }, head });
  for (const iconless of [false, true]) {
    await set({ iconless, rate: true });
    await page.mouse.move(0, 0);
    await page.locator('[data-vk-views]').hover();
    const seen = await page.evaluate(() => {
      const cell = document.querySelector('[data-vk-views]');
      const number = cell.querySelector('[data-vk-number]');
      const style = getComputedStyle(cell, '::before');
      const outer = cell.getBoundingClientRect();
      const left = outer.left + parseFloat(style.left);
      const middle = outer.top + parseFloat(style.top) + parseFloat(style.marginTop) + parseFloat(style.height) / 2;
      const range = document.createRange();
      range.selectNodeContents(number);
      const text = range.getBoundingClientRect();
      const icon = cell.querySelector('svg path').getBoundingClientRect();
      return {
        left: Math.min(text.left, cell.querySelector('[data-vk-no-icon]') ? Infinity : icon.left) - left,
        right: left + parseFloat(style.width) - text.right,
        text: text.top + text.height / 2 - middle,
        icon: icon.top + icon.height / 2 - middle,
        others: [...cell.querySelectorAll('*')].filter((el) => ['::before', '::after'].some((at) => getComputedStyle(el, at).content !== 'none')).length,
      };
    });
    assert.ok(Math.abs(seen.left - seen.right) < 0.5, JSON.stringify(seen));
    assert.ok(Math.abs(seen.text) < 1, JSON.stringify(seen));
    if (!iconless) assert.ok(Math.abs(seen.icon) < 0.5, JSON.stringify(seen));
    assert.equal(seen.others, 0);
  }
});
