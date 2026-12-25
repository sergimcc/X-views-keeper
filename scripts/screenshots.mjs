// Draws the README images in docs/ from the real extension on a simulated timeline.
// Usage: node scripts/screenshots.mjs   (after npm run build)
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

const { chromium } = createRequire(import.meta.url)('playwright');
const EXTENSION = resolve(import.meta.dirname, '../extension');
const GREY = 'rgb(113, 118, 123)';
const LINES = {
  reply: 'M4 5h16v11h-8l-5 4v-4H4z',
  retweet: 'M7 8h10v7m0 0-3-3m3 3 3-3M17 18H7v-7m0 0-3 3m3-3 3 3',
  like: 'M12 20C5 15 3 12 3 8.8A4.5 4.5 0 0 1 12 7a4.5 4.5 0 0 1 9 1.8C21 12 19 15 12 20z',
  bookmark: 'M6 4h12v16l-6-4-6 4z',
};
const idFrom = (hours) => String(BigInt(Math.round(Date.now() - hours * 3600000 - 1288834974657)) << 22n);
const POSTS = [
  { name: 'Mountain Diary', color: '#00ba7c', text: 'Sunrise at 3,000 metres. Worth every step.', hours: 5, counts: [142, 860, 9400, 96, 1830], views: 412300 },
  { name: 'Tiny Kitchen', color: '#ff7a00', text: 'Three ingredients, ten minutes, zero dishes.', hours: 9, counts: [38, 120, 1700, 14, 640], views: 58120 },
  { name: 'Night Trains', color: '#7856ff', text: 'Woke up in another country again.', hours: 20, counts: [12, 45, 530, 6, 88], views: 12345 },
];
for (const post of POSTS) post.id = idFrom(post.hours);

const compact = (n) => new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(n);
const action = (name, n) => `<div class="cell${n ? ' wide' : ''}"><button data-testid="${name}"><div class="in"><div class="ic"><svg viewBox="0 0 24 24"
  fill="none" stroke="currentColor" stroke-width="1.8"><path d="${LINES[name]}"/></svg></div>${n ? `<div class="n"><span
  data-testid="app-text-transition-container"><span><span>${compact(n)}</span></span></span></div>` : ''}</div></button></div>`;
const timeline = `<!doctype html><html lang="en"><meta charset="utf-8"><style>
  body { margin: 0; width: 640px; background: #000; color: #e7e9ea; font: 17px/23px "Segoe UI", system-ui, sans-serif }
  article { display: flex; gap: 14px; padding: 20px 22px; border-bottom: 1px solid #2f3336 } article > div { flex: 1 }
  .face { flex: none !important; width: 46px; height: 46px; border-radius: 50% } a { color: ${GREY}; text-decoration: none }
  [role=group] { display: flex; margin-top: 14px } .cell { display: flex } .wide { flex: 1 }
  button { all: unset; color: ${GREY}; font-size: 15px; padding-right: 12px } .in { display: flex; align-items: center } .ic { display: inline-flex }
  .n { padding-left: 5px } svg { width: 21px; height: 21px }</style><body>${POSTS.map(({ id, name, color, text, hours, counts }) => `
  <article data-testid="tweet"><div class="face" style="background:${color}"></div><div><b>${name}</b> <a href="/p/status/${id}"><time>· ${hours}h</time></a>
  <div data-testid="tweetText">${text}</div><div role="group">${action('reply', counts[0])}${action('retweet', counts[1])}${action('like', counts[2])}${action('bookmark')}</div></div></article>`).join('')}`;
const response = POSTS.map(({ id, views, counts: [reply_count, retweet_count, favorite_count, quote_count, bookmark_count] }) => (
  { rest_id: id, views: { count: String(views) }, counts: { reply_count, retweet_count, favorite_count, quote_count, bookmark_count } }));

const context = await chromium.launchPersistentContext('', {
  channel: 'chromium', deviceScaleFactor: 2, args: [`--disable-extensions-except=${EXTENSION}`, `--load-extension=${EXTENSION}`],
});
const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
await context.route('https://x.com/**', (route) => (route.request().url().includes('/graphql/')
  ? route.fulfill({ json: response }) : route.fulfill({ contentType: 'text/html', body: timeline })));
const id = createHash('sha256').update(EXTENSION).digest('hex').slice(0, 32).replace(/./g, (c) => String.fromCharCode(97 + parseInt(c, 16)));

async function shots(settings, hover) {
  await worker.evaluate(async (s) => { await chrome.storage.local.clear(); await chrome.storage.local.set(s); }, settings);
  const page = await context.newPage();
  await page.setViewportSize({ width: 640, height: 372 });
  await page.goto('https://x.com/home');
  await page.evaluate(async () => (await fetch('/i/api/graphql/x')).text());
  await page.waitForTimeout(500);
  if (hover) await page.locator('[data-vk-views]').nth(1).hover();
  await page.waitForTimeout(600);
  const feed = await page.screenshot();
  const popup = await context.newPage();
  await popup.setViewportSize({ width: 320, height: 300 });
  await popup.goto(`chrome-extension://${id}/popup.html`);
  await popup.waitForTimeout(400);
  const panel = await popup.screenshot({ fullPage: true });
  await page.close();
  await popup.close();
  return { feed, panel };
}
const src = (data) => `data:image/png;base64,${data.toString('base64')}`;
const browser = await chromium.launch();
async function draw(file, width, height, body) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 2 });
  await page.setContent(`<style>* { box-sizing: border-box; margin: 0 } body { width: ${width}px; height: ${height}px; background: #16181c;
    font-family: "Segoe UI", system-ui, sans-serif; display: flex; flex-direction: column; align-items: center; justify-content: center }
    .row { display: flex; gap: 40px; align-items: center } img { display: block }
    .shot { border-radius: 20px; box-shadow: 0 20px 60px rgb(0 0 0 / .5) }</style>${body}`);
  await page.screenshot({ path: `docs/${file}` });
  await page.close();
}
const first = await shots({}, true);
const second = await shots({ color: '#f91880', rate: true }, false);
await draw('timeline.png', 1280, 640, `<img class="shot" width="800" src="${src(first.feed)}">`);
await draw('popup.png', 1280, 640, `<div class="row"><img class="shot" width="350" src="${src(second.panel)}"><img class="shot" width="720" src="${src(second.feed)}"></div>`);
await browser.close();
await context.close();
console.log('Images written to docs/');
