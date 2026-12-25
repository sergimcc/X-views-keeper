// Every place X may keep its numbers, and what the hover card does with them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { timeline } from './x-page.mjs';
import { check, context, drawn, one, open, openPopup, page, set, settle, useLayout, worker } from './harness.mjs';

const cell = () => page.locator('[data-vk-views]');
const card = () => page.locator('[data-vk-card]');
const figures = () => card().locator('[data-vk-figure]').evaluateAll((all) => Object.fromEntries(all.map((el) => [el.dataset.vkFigure, el.textContent])));
const idFrom = (hours) => String(BigInt(Date.now() - hours * 3600000 - 1288834974657) << 22n);
/** A post the way X's newer responses send it. */
const newer = (id, extra) => ({ rest_id: id, views: { count: '2000' }, ...extra });

check('reads the numbers of the newer responses, with those from before an edit', async () => {
  await set({ rate: true, quoted: true });
  const data = newer('100', {
    counts: { reply_count: 10, retweet_count: 15, favorite_count: 20 },
    previous_counts: { favorite_count: 5 },
    quoted_tweet_results: { result: { rest_id: '200', views: { count: '5400' } } },
  });
  await open({ posts: one({ quoted: '<div role="link"><time>2h</time></div>' }), data });
  assert.deepEqual(await drawn(), { 100: ['2K · 2.5%'] });
  assert.equal(await page.locator('[data-vk-quote-views]').textContent(), '5.4K Views');
});

for (const removed of [false, true]) {
  check(`reads the first screen when X writes it into the page${removed ? ', in scripts that delete themselves' : ''}`, async () => {
    const json = JSON.stringify(JSON.stringify(timeline({ 100: 12345 }))).replace(/</g, '\\x3C');
    const head = `<script>window.$R = [{ kind: 0, value: ${json} }];${removed ? 'document.currentScript.remove()' : ''}</script>`;
    await open({ posts: one(), head });
    await settle();
    assert.deepEqual(await drawn(), { 100: ['12.3K'] });
  });
}

test("reads the views from the bar's own description", async () => {
  useLayout('testid');
  for (const [lang, label, expected] of [
    ['en', '27 replies, 11 reposts, 88 likes, 30942 views', '30.9K'],
    ['es', '27 respuestas, 88 Me gusta, 30.942 visualizaciones', '30,9\u00a0mil'],
    ['zh', '27 回复、88 喜欢、30942 次观看', '3万'],
  ]) {
    await open({ posts: one().replace('role="group"', `role="group" aria-label="${label}"`), lang });
    await settle();
    assert.deepEqual(await drawn(), { 100: [expected] }, lang);
  }
});

test("does not take other numbers in the bar's description for views", async () => {
  useLayout('testid');
  await open({ posts: one().replace('role="group"', 'role="group" aria-label="27 replies, 1.2K views, 88 likes"') });
  await settle();
  assert.deepEqual(await drawn(), { 100: [] });
});

test("finds the post in React's data for the bar, with an encoded id", async () => {
  useLayout('engagement');
  await open({ posts: one() });
  await page.evaluate(() => {
    const bar = document.querySelector('[role="group"]');
    const post = { __id: btoa('Tweet:100'), views: { count: '77' }, counts: { reply_count: 1 } };
    bar.__reactFiber$x = { memoizedProps: { children: [{ props: { tweet: post } }] } };
    bar.append(document.createElement('i'));
  });
  await settle();
  assert.deepEqual(await drawn(), { 100: ['77'] });
});

check('the hover card shows everything X sent', async () => {
  const id = idFrom(4.5);
  const counts = { reply_count: 10, retweet_count: 15, favorite_count: 25, quote_count: 3, bookmark_count: 1200 };
  await open({ posts: one({ id }), data: newer(id, { counts }) });
  await cell().hover();
  await card().waitFor();
  assert.equal(await card().locator('b').textContent(), '2,000 Views');
  assert.deepEqual(await figures(), { rate: '2.5%', hourly: '444/h', quotes: '3', bookmarks: '1.2K', age: '4 hr. ago' });
  const inside = await card().evaluate((el) => {
    const { left, top, right, bottom } = el.getBoundingClientRect();
    return left >= 0 && top >= 0 && right <= innerWidth && bottom <= innerHeight;
  });
  assert.equal(inside, true);
  await page.mouse.move(0, 0);
  assert.equal(await card().count(), 0);
});

check('the hover card leaves out what X did not send, and can be turned off', async () => {
  await open({ posts: one(), counts: { 100: 10 } });
  await cell().hover();
  await card().waitFor();
  assert.deepEqual(await figures(), {});
  await page.mouse.move(0, 0);
  await set({ card: false });
  await cell().hover();
  await page.waitForTimeout(400);
  assert.equal(await card().count(), 0);
  assert.equal(await cell().locator('button').getAttribute('title'), '10 Views');
});

test('the shortcut turns views off and on', async () => {
  useLayout('testid');
  await open({ posts: one(), counts: { 100: 10 } });
  const press = () => worker.evaluate(() => chrome.commands.onCommand.dispatch('toggle-views'));
  await press();
  await cell().waitFor({ state: 'hidden' });
  await press();
  await cell().waitFor({ state: 'visible' });
  const commands = await worker.evaluate(() => chrome.commands.getAll());
  assert.ok(commands.some(({ name }) => name === 'toggle-views'));
});

test('the popup offers to reload X only when the open tab needs it', async () => {
  useLayout('testid');
  await open({ posts: one(), counts: { 100: 10 } });
  const popup = await openPopup();
  // The popup is a tab here, so it is told which tab is behind it.
  const offered = async (url, alive) => {
    await popup.addInitScript(([address, answers]) => {
      chrome.tabs.query = async () => [{ id: 1, url: address }];
      chrome.tabs.sendMessage = async () => { if (answers) return 'pong'; throw new Error('no receiver'); };
    }, [url, alive]);
    await popup.reload();
    await popup.waitForTimeout(150);
    return popup.locator('#reload').isVisible();
  };
  assert.equal(await offered('https://x.com/home', false), true);
  assert.equal(await offered('https://x.com/home', true), false);
  assert.equal(await offered('https://example.com/', false), false);
  await popup.close();
  // And the real tab does answer.
  const answer = await worker.evaluate(async () => {
    const tabs = await chrome.tabs.query({});
    const all = await Promise.all(tabs.map((tab) => chrome.tabs.sendMessage(tab.id, 'ping').catch(() => null)));
    return all.includes('pong');
  });
  assert.equal(answer, true);
  assert.ok(context);
});
