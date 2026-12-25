// X's responses damaged, huge or changed, and the report that says what happened.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { timeline } from './x-page.mjs';
import { context, drawn, one, open, openPopup, page, post, settle, useLayout, worker } from './harness.mjs';

const API = 'https://x.com/i/api/graphql/abc/Extra';
/** One more response, exactly as given. Returns what the page itself reads from it. */
async function respond(body, contentType = 'application/json') {
  await page.route(API, (route) => route.fulfill({ body, contentType }));
  const read = await page.evaluate(async (url) => (await fetch(url)).text(), API);
  await page.unroute(API);
  await settle();
  return read;
}
const report = async () => {
  await page.evaluate(() => document.dispatchEvent(new CustomEvent('vk-report')));
  return page.evaluate(() => JSON.parse(document.documentElement.dataset.vkReport));
};

test('survives damaged responses, and the page still gets them untouched', async () => {
  useLayout('testid');
  await open({ posts: one(), counts: { 100: 2000 } });
  const good = JSON.stringify(timeline({ 100: 9 }));
  for (const body of ['', '<html>Rate limited</html>', good.slice(0, -20), 'null', '[]', '"text"', '{"rest_id":null}',
    '{"rest_id":"100","views":null}', '{"rest_id":"100","views":{"count":"many"}}', '{"rest_id":"100","views":{"count":-1}}',
    '{"rest_id":"100","views":{"count":[7]}}', '{"rest_id":"100","views":{"count":true}}', '{"rest_id":"100","views":{"count":1e30}}']) {
    assert.equal(await respond(body), body);
    assert.deepEqual(await drawn(), { 100: ['2K'] }, body);
  }
});

test('reads a response sent in pieces, one JSON per line', async () => {
  useLayout('testid');
  await open({ posts: one() + post({ id: '200' }) });
  await respond([JSON.stringify(timeline({ 100: 1500 })), '', 'broken {', JSON.stringify(timeline({ 200: 2500 }))].join('\n'));
  assert.deepEqual(await drawn(), { 100: ['1.5K'], 200: ['2.5K'] });
});

test('reads the views under other names', async () => {
  useLayout('testid');
  for (const fields of [{ view_count_info: { count: '3000' } }, { view_count: 3000 }, { counts: { view_count: 3000 } }]) {
    await open({ posts: one(), data: { rest_id: '100', legacy: {}, ...fields } });
    assert.deepEqual(await drawn(), { 100: ['3K'] }, JSON.stringify(fields));
  }
});

test('reads page data that points back at itself, without hanging', async () => {
  useLayout('testid');
  const head = `<script>
    const nodes = Array.from({ length: 40 }, (_, i) => ({ i }));
    for (const node of nodes) node.all = nodes; // every path through these is endless
    window.__INITIAL_STATE__ = { nodes, post: { rest_id: '100', views: { count: '4000' } } };
  </script>`;
  await open({ posts: one(), head });
  await settle();
  assert.deepEqual(await drawn(), { 100: ['4K'] });
});

test('reads a response with 10,000 posts', async () => {
  useLayout('testid');
  await open({ posts: one() });
  await respond(JSON.stringify(timeline(Object.fromEntries(Array.from({ length: 10000 }, (_, i) => [String(i + 1), 6000])))));
  assert.deepEqual(await drawn(), { 100: ['6K'] });
});

test('does not hold on to streams and media', async () => {
  useLayout('testid');
  await open({ posts: one() });
  for (const type of ['text/event-stream', 'video/mp4']) await respond(JSON.stringify(timeline({ 100: 10 })), type);
  assert.deepEqual(await drawn(), { 100: [] });
});

test('one post that cannot be read does not stop the others', async () => {
  useLayout('testid');
  await open({ posts: one() + post({ id: '200' }) });
  await page.evaluate(() => {
    document.querySelector('[data-post="100"]').querySelectorAll = () => { throw new TypeError('secret words of a post'); };
  });
  await respond(JSON.stringify(timeline({ 100: 1500, 200: 2500 })));
  assert.deepEqual((await page.locator('[data-post="200"] [data-vk-views]').allTextContents()), ['2.5K']);
});

test('the report says what failed, without posts, people or addresses', async () => {
  useLayout('testid');
  const posts = post({ id: '1234567', user: 'someone' }) + post({ id: '7654321', user: 'another' });
  await open({ posts, counts: { 1234567: 2000 }, path: '/someone' });
  await respond('{"rest_id":"7654321","legacy":{"full_text":"private words"},"new_views_name":{"count":"5"}}');
  await respond('not json');
  const found = await report();
  assert.deepEqual(found.posts, { drawn: 1, 'no count': 1 });
  assert.equal(found.unreadable, 1);
  assert.match(found.fieldsWithoutViews, /new_views_name/);
  assert.match(found.markup, /button\[data-testid=like\]/);
  assert.equal(found.page, 'profile or other');
  assert.doesNotMatch(JSON.stringify(found), /someone|another|1234567|7654321|private|Post /);
});

test('the popup copies the report', async () => {
  useLayout('testid');
  await open({ posts: one(), counts: { 100: 2000 } });
  const tab = await worker.evaluate(async () => {
    for (const { id } of await chrome.tabs.query({})) if (await chrome.tabs.sendMessage(id, 'ping').catch(() => null)) return id;
  });
  await context.addInitScript((id) => {
    if (location.protocol !== 'chrome-extension:') return;
    chrome.tabs.query = async () => [{ id, url: 'https://x.com/home' }];
    navigator.clipboard.writeText = async (text) => { window.copied = text; };
  }, tab);
  const popup = await openPopup();
  await popup.locator('summary').click();
  await popup.locator('#report').click();
  await popup.waitForFunction(() => window.copied);
  const copied = JSON.parse(await popup.evaluate(() => window.copied));
  assert.match(copied.viewkeeper, /^\d+\.\d+\.\d+$/);
  assert.deepEqual(copied.tab.posts, { drawn: 1 });
  assert.equal(await popup.locator('#report').textContent(), 'Copied');
  assert.equal(await page.evaluate(() => document.documentElement.dataset.vkReport), undefined);
  await popup.close();
});
