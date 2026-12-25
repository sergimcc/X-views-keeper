// Our button has to look like X's own, whatever the theme and whatever state X's buttons are in.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { THEMES, themeCss } from './x-page.mjs';
import { check, drawn, one, open, openPopup, page, set, settle, useLayout } from './harness.mjs';

const BLUE = 'rgb(29, 155, 240)';
const ORANGE = 'rgb(255, 122, 0)';
const style = (theme, extra = '') => `<style id="theme">${themeCss(THEMES[theme])}</style>${extra}`;
const cell = () => page.locator('[data-vk-views]');
/** Colours of our icon and number, once transitions have ended. */
const colours = async () => {
  await settle();
  return cell().evaluate((el) => ['svg', '[data-vk-number]'].map((s) => getComputedStyle(el.querySelector(s)).color));
};
const inPage = (run, arg) => page.evaluate(run, arg);

for (const [theme, { grey }] of Object.entries(THEMES)) {
  check(`same grey as X's buttons, ${theme} theme`, async () => {
    await open({ posts: one(), counts: { 100: 10 }, head: style(theme) });
    assert.deepEqual(await colours(), [grey, grey]);
  });
}

check('follows a grey we have never seen', async () => {
  await open({ posts: one(), counts: { 100: 10 }, head: `<style>${themeCss({ background: '#111', grey: 'rgb(150, 151, 152)' })}</style>` });
  assert.deepEqual(await colours(), ['rgb(150, 151, 152)', 'rgb(150, 151, 152)']);
});

check('changes with the theme, without a reload', async () => {
  await open({ posts: one(), counts: { 100: 10 }, head: style('dark') });
  await inPage((css) => {
    document.getElementById('theme').textContent = css;
    document.body.style.colorScheme = 'light';
  }, themeCss(THEMES.light));
  assert.deepEqual(await colours(), [THEMES.light.grey, THEMES.light.grey]);
});

check("does not keep the state of X's button it was copied from", async () => {
  // Hovered and faded, as X draws it when replies are closed.
  await open({ posts: one(), head: style('dark') + `<style>[role="group"] > :first-child button { color: ${BLUE} !important; opacity: .5 }</style>`, counts: { 100: 10 } });
  assert.deepEqual(await colours(), [THEMES.dark.grey, THEMES.dark.grey]);
  assert.equal(await cell().locator('button').evaluate((b) => getComputedStyle(b).opacity), '1');
});

test('does not copy the green of a post you reposted', async () => {
  useLayout('testid');
  const posts = one({ replies: '' }).replace('data-testid="retweet"', 'data-testid="unretweet" style="color:rgb(0,186,124)"');
  await open({ posts, counts: { 100: 10 }, head: style('dark') });
  assert.deepEqual(await drawn(), { 100: ['10'] });
  assert.deepEqual(await colours(), [THEMES.dark.grey, THEMES.dark.grey]);
});

check("turns X's accent colour on hover, with its round background", async () => {
  await open({ posts: one(), counts: { 100: 10 }, head: style('dark') });
  await cell().hover();
  assert.deepEqual(await colours(), [BLUE, BLUE]);
  const halo = () => cell().locator('[data-vk-icon]').evaluate((el) => getComputedStyle(el, '::before').backgroundColor);
  assert.notEqual(await halo(), 'rgba(0, 0, 0, 0)');
  await page.mouse.move(0, 0);
  assert.deepEqual(await colours(), [THEMES.dark.grey, THEMES.dark.grey]);
  assert.equal(await halo(), 'rgba(0, 0, 0, 0)');
});

test('uses the accent colour chosen in X', async () => {
  useLayout('testid');
  const pink = 'rgb(249, 24, 128)';
  const posts = one().replace('Post 100', `Post <a href="/hashtag/x" style="color:${pink}">#x</a>`);
  await open({ posts, counts: { 100: 10 }, head: style('dark') });
  await cell().hover();
  assert.deepEqual(await colours(), [pink, pink]);
});

check('a colour of your own, also on hover, and back to the one of X', async () => {
  const pink = 'rgb(249, 24, 128)';
  await open({ posts: one(), counts: { 100: 10 }, head: style('dark') });
  await set({ color: '#f91880' });
  assert.deepEqual(await colours(), [pink, pink]);
  await cell().hover();
  assert.deepEqual(await colours(), [pink, pink]);
  await page.mouse.move(0, 0);
  await set({ color: 'auto' });
  assert.deepEqual(await colours(), [THEMES.dark.grey, THEMES.dark.grey]);
});

check('highlighted posts are orange, but their extra figures stay grey', async () => {
  await set({ highlight: 5, perHour: true });
  const id = String(BigInt(Date.now() - 7200000 - 1288834974657) << 22n);
  await open({ posts: one({ id }), counts: { [id]: 10 }, head: style('dark') });
  assert.deepEqual(await colours(), [ORANGE, ORANGE]);
  assert.equal(await cell().locator('[data-vk-more]').evaluate((el) => getComputedStyle(el).color), THEMES.dark.grey);
});

test("the popup dresses in X's theme and accent", async () => {
  useLayout('testid');
  const popup = await openPopup();
  const look = () => popup.evaluate(() => [document.documentElement.dataset.theme, getComputedStyle(document.body).backgroundColor,
    getComputedStyle(document.documentElement).getPropertyValue('--accent')]);
  for (const [theme, { background }] of Object.entries(THEMES)) {
    const posts = one().replace('Post 100', 'Post <a style="color:rgb(120,86,255)">#x</a>');
    await open({ posts, counts: { 100: 10 }, head: style(theme) });
    await settle();
    assert.deepEqual(await look(), [theme, background, 'rgb(120, 86, 255)']);
  }
  await popup.close();
});
