// Shared by the test files. Runs the built extension in Chromium. Every request to x.com is answered from here.
import { test, before, after, beforeEach, afterEach } from 'node:test';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { post as layout, page as xPage, timeline } from './x-page.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const EXTENSION = resolve(import.meta.dirname, '../extension');
const API = 'https://x.com/i/api/graphql/abc/HomeTimeline';

export let context, page, requests;
export let worker;
let html, response;
export let markup; // which of X's layouts the current test runs on

before(async () => {
  context = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    args: [`--disable-extensions-except=${EXTENSION}`, `--load-extension=${EXTENSION}`],
  });
  worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  await context.route('https://x.com/**', (route) => {
    const url = route.request().url();
    if (url.endsWith('/favicon.ico')) return route.fulfill({ status: 404 });
    requests.push(url);
    return url.includes('/graphql/')
      ? route.fulfill({ json: response })
      : route.fulfill({ contentType: 'text/html', body: html });
  });
});
after(() => context?.close());
beforeEach(async () => { await worker.evaluate(() => chrome.storage.local.clear()); requests = []; page = await context.newPage(); });
afterEach(() => page.close());

export async function open({ posts, counts, data, path = '/home', lang, head, via = 'fetch' }) {
  html = xPage({ posts, lang, head });
  response = data ?? timeline(counts ?? {});
  await page.goto('https://x.com' + path);
  if (counts || data) await load(via);
}

/** What X's own code does: ask for a timeline, by fetch or XMLHttpRequest. */
export async function load(via = 'fetch') {
  await page.evaluate(async ([url, how]) => {
    if (how === 'fetch') return void (await (await fetch(url)).text());
    await new Promise((done) => {
      const xhr = new XMLHttpRequest();
      xhr.open('GET', url);
      if (how === 'xhr-json') xhr.responseType = 'json';
      xhr.onload = done;
      xhr.send();
    });
  }, [API, via]);
  await settle();
}
export const settle = () => page.waitForTimeout(250);

/** { postId: [text of each views button we drew] } */
export const drawn = () => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('article')].map((a) =>
  [a.dataset.post, [...a.querySelectorAll('[data-vk-views]')].map((v) => v.textContent.trim())])));

export const post = (options) => layout(markup, options);
export const one = (options) => post({ id: '100', ...options });

export const openPopup = async () => {
  const popup = await context.newPage();
  popup.setDefaultTimeout(5000);
  // Chromium derives an unpacked extension's id from its folder: SHA-256, with hex digits mapped to a-p.
  const id = createHash('sha256').update(EXTENSION).digest('hex').slice(0, 32)
    .replace(/./g, (c) => String.fromCharCode(97 + parseInt(c, 16)));
  await popup.goto(`chrome-extension://${id}/popup.html`);
  return popup;
};

/** Runs a test on both of X's current layouts. */
export function check(name, run) {
  for (const each of ['engagement', 'testid']) {
    test(`${name} [${each}]`, async () => { markup = each; await run(); });
  }
}

export const useLayout = (name) => { markup = name; };
export const respondWith = (counts) => { response = timeline(counts); };
export const badge = () => worker.evaluate(() => chrome.action.getBadgeText({}));

/** Saves settings the way the popup does. */
export async function set(settings) {
  await worker.evaluate((s) => chrome.storage.local.set(s), settings);
  await settle();
}
