// What is usual for each account, posts that break out of it, a profile's report and small accounts that reach far.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { check, context, drawn, open, openPopup, page, post, set, settle, useLayout, worker } from './harness.mjs';

const idFrom = (hours) => String((BigInt(Math.round(Date.now() - hours * 3600000 - 1288834974657)) << 22n));
/** A post the way X sends it, with its author. */
const full = ({ id, user = 'ana', followers = 1000, views, reply, media, likes = 10 }) => ({
  rest_id: id,
  core: { user_results: { result: { rest_id: '9', core: { screen_name: user }, legacy: { followers_count: followers } } } },
  views: { count: String(views) },
  legacy: {
    reply_count: 0, retweet_count: 0, favorite_count: likes, full_text: 'x', ...(reply && { in_reply_to_status_id_str: '1' }),
    entities: { urls: [], ...(media && { media: [{ type: media }] }) },
  },
});
const show = (posts, options) => open({ posts: posts.map(({ id, user = 'ana' }) => post({ id, user })).join(''), data: posts.map(full), ...options });

async function radar(path) {
  const tab = await worker.evaluate(async () => {
    for (const { id } of await chrome.tabs.query({})) if (await chrome.tabs.sendMessage(id, 'ping').catch(() => null)) return id;
  });
  await context.addInitScript((id) => {
    if (location.protocol === 'chrome-extension:') chrome.tabs.query = async () => [{ id, url: 'https://x.com/' }];
  }, tab);
  const popup = await openPopup();
  await popup.locator('#top').click();
  await popup.locator('#panel > *').first().waitFor(); // filled once the tab answers
  return popup;
}
const usualPosts = (n = 6) => Array.from({ length: n }, (_, i) => ({ id: idFrom(30 + i), views: 1000 }));

check('marks a post far above what is usual for its account', async () => {
  const star = { id: idFrom(20), views: 6500 };
  const above = { id: idFrom(21), views: 2900 };
  await show([...usualPosts(), star, above]);
  const found = await drawn();
  assert.deepEqual(found[star.id], ['6.5K · ×6.5']);
  assert.deepEqual(found[above.id], ['2.9K']);
  assert.equal(await page.locator('[data-vk-breakout]').count(), 1);
  await set({ breakout: false });
  assert.equal(await page.locator('[data-vk-breakout]').count(), 0);
});

check('says nothing about an account until it knows enough posts, and leaves replies out', async () => {
  const star = { id: idFrom(20), views: 50000 };
  await show([...usualPosts(4), star]);
  assert.deepEqual((await drawn())[star.id], ['50K']);
  // Replies get few views: they would make any post look extraordinary.
  await show([...usualPosts(4), star, ...[1, 2, 3].map((i) => ({ id: idFrom(50 + i), views: 5, reply: true }))]);
  assert.deepEqual((await drawn())[star.id], ['50K']);
  // Nor do posts that are still collecting views count as usual.
  await show([...usualPosts(4), star, ...[1, 2, 3].map((i) => ({ id: idFrom(i), views: 5 }))]);
  assert.deepEqual((await drawn())[star.id], ['50K']);
});

test('the report of a profile says what is usual, what works and what broke out', async () => {
  useLayout('testid');
  const at = (day, hour) => { const d = new Date(); d.setDate(d.getDate() - day); d.setHours(hour, 30, 0, 0); return String(BigInt(d.getTime() - 1288834974657) << 22n); };
  const posts = [
    ...[2, 3, 4, 5].map((day) => ({ id: at(day, 10), views: 1000, likes: 50 })),
    ...[2, 3, 4].map((day) => ({ id: at(day, 19), views: 2000, media: 'video', likes: 100 })),
    { id: at(6, 10), views: 9000, likes: 450 },
    { id: at(7, 10), user: 'other', views: 777777 },
  ];
  await show(posts, { path: '/Ana' });
  const popup = await radar();
  const panel = popup.locator('#panel');
  assert.equal(await popup.locator('.tabs button').first().textContent(), '@ana');
  assert.deepEqual(await panel.locator('dd').allTextContents(), ['1.5K', '5%', '150%']);
  assert.match(await panel.textContent(), /Posts loaded: 8/);
  assert.match(await panel.textContent(), /Works bestVideo · ×1\.3/);
  assert.match(await panel.textContent(), /18–21 h · ×1\.3/);
  assert.equal(await panel.locator('rect').count(), 8);
  assert.equal(await panel.locator('rect.high').count(), 1);
  assert.deepEqual(await panel.locator('a strong').allTextContents(), ['×9', '×2', '×2']);
  assert.doesNotMatch(await panel.textContent(), /777/);
  await popup.close();
});

test('a profile with few posts loaded asks to scroll', async () => {
  useLayout('testid');
  await show(usualPosts(2), { path: '/ana' });
  const popup = await radar();
  assert.match(await popup.locator('#panel').textContent(), /at least 5 posts/);
  await popup.close();
});

test('finds small accounts that reach far, and has no profile tab in the timeline', async () => {
  useLayout('testid');
  await show([
    { id: idFrom(9), user: 'small', followers: 200, views: 20000 },
    { id: idFrom(8), user: 'big', followers: 900000, views: 9000000 },
    { id: idFrom(7), user: 'tiny', followers: 3, views: 5000 },
    { id: idFrom(6), user: 'quiet', followers: 2000, views: 1500 },
  ]);
  const popup = await radar();
  assert.deepEqual(await popup.locator('.tabs button').allTextContents(), ['Rising', 'Gems']);
  await popup.getByRole('button', { name: 'Gems' }).click();
  assert.deepEqual(await popup.locator('#panel strong').allTextContents(), ['×100']);
  assert.match(await popup.locator('#panel a').textContent(), /@small · 200 followers/);
  await popup.close();
});

check('nothing about accounts can break the view counts', async () => {
  const strange = [
    { core: 7 }, { core: { user_results: { result: { core: { screen_name: { a: 1 } } } } } }, { legacy: { entities: { media: 'x', urls: 5 } } },
    { legacy: { extended_entities: { media: [null] } } }, { core: { user_results: { result: null } }, legacy: { entities: { urls: null } } },
  ];
  for (const extra of strange) {
    await open({ posts: post({ id: '100' }), data: { rest_id: '100', views: { count: '2000' }, ...extra } });
    assert.deepEqual(await drawn(), { 100: ['2K'] }, JSON.stringify(extra));
  }
});

check('the details compare with the account', async () => {
  const star = { id: idFrom(20), views: 6500 };
  await show([star, ...usualPosts()]);
  await page.locator('[data-vk-views]').first().hover();
  await page.locator('[data-vk-card]').waitFor();
  const figure = (name) => page.locator(`[data-vk-figure="${name}"]`).textContent();
  assert.equal(await figure('breakout'), '×6.5');
  assert.equal(await figure('reach'), '650%');
  await settle();
});

/** The rows of the panel that is open, as [name, small line]. */
const listed = (popup) => popup.locator('#panel a').evaluateAll((rows) => rows.map((a) => [a.querySelector('span').textContent, a.querySelector('small').textContent]));
const says = (post, legacy, rest = {}) => ({ ...full(post), ...rest, legacy: { ...full(post).legacy, full_text: undefined, ...legacy } });
/** A post in the newer layout, where nothing marks its text and no link names its author. */
const bare = ({ id }) => post({ id, user: 'i' }).replace(/<p>.*?<\/p>/, '').replace(/<div data-testid="tweetText">.*?<\/div>/, '');

check('names each post by how it begins, or by what it is and when, never by its number', async () => {
  const at = (hours) => ({ id: idFrom(hours), views: Math.round(9000000 / hours) });
  const [plain, reply, photo, nothing, long] = [10, 11, 12, 13, 14].map(at);
  await open({
    posts: [plain, reply, photo, nothing, long].map(bare).join(''),
    data: [
      says(plain, { full_text: 'Me han contratado\n\ncomo AI &amp; Strategist https://t.co/abc https://t.co/pic', entities: { urls: [{ url: 'https://t.co/abc', display_url: 'opereit.ai' }] } }),
      says(reply, {}, { details: { full_text: '@bob @eve Gracias a los dos', display_text_range: [10, 27] } }),
      says({ ...photo, media: 'photo' }, { full_text: 'https://t.co/pic' }),
      says(nothing, {}),
      says(long, {}, { note_tweet: { note_tweet_results: { result: { text: '😀'.repeat(300) } } } }),
    ],
  });
  const popup = await radar();
  const found = await listed(popup);
  assert.deepEqual(found[0][0], 'Me han contratado como AI & Strategist opereit.ai');
  assert.match(found[0][1], /^@ana · /);
  assert.equal(found[1][0], 'Gracias a los dos');
  assert.match(found[2][0], /^Photo · \w+ \d+, \d+:\d\d/);
  assert.match(found[3][0], /^\w+ \d+, \d+:\d\d/);
  assert.equal(found[4][0], '😀'.repeat(120));
  assert.equal(found.length, 5);
  assert.doesNotMatch(await popup.locator('#panel').textContent(), /\d{15}/);
  await popup.close();
});

test('takes the text from the page when X\'s answer has none, but not a name or a quote', async () => {
  useLayout('engagement');
  const one = { id: idFrom(10), views: 90000 };
  await open({
    posts: post({ id: one.id, quoted: '<div role="link"><p>A much longer text that belongs to the quoted post</p></div>' })
      .replace('<p>', '<a href="/ana"><span dir="auto">A very long display name indeed</span></a><p>'),
    data: [says(one, {})],
  });
  const popup = await radar();
  assert.equal((await listed(popup))[0][0], 'Post ' + one.id);
  await popup.close();
});

check('leaves ads out of the lists, but still shows their views', async () => {
  const [fine, ad, labelled] = [10, 11, 12].map((hours) => ({ id: idFrom(hours), user: 'u' + hours, followers: 100, views: 80000 }));
  await open({
    posts: [fine, ad].map((each) => post(each)).join('') + post(labelled)
      .replace('<article', `<article aria-labelledby="a b-promoted"`).replace('</article>', '<span id="b-promoted">Ad</span></article>'),
    data: [full(fine), { itemContent: { promotedMetadata: { x: 1 }, tweet_results: { result: full(ad) } } }, full(labelled)],
  });
  assert.equal(Object.values(await drawn()).filter(([views]) => views === '80K').length, 3);
  const popup = await radar();
  assert.equal((await listed(popup)).length, 1);
  await popup.getByRole('button', { name: 'Gems' }).click();
  assert.match((await listed(popup))[0][1], /^@u10 · 100 followers/);
  assert.equal((await listed(popup)).length, 1);
  await popup.close();
});
