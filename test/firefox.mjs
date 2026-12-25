// The part that runs inside X's pages, in Firefox. Playwright can't install extensions there, so the script is
// loaded by the page itself, as a userscript would be. The popup and the installation are not covered.
// Usage: npm run test:firefox   (needs: npx playwright install firefox)
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { page as xPage, post, timeline } from './x-page.mjs';

const { firefox } = createRequire(import.meta.url)('playwright');
const script = readFileSync(new URL('../extension/content.js', import.meta.url), 'utf8');
let browser;
before(async () => { browser = await firefox.launch(); });
after(() => browser?.close());

for (const layout of ['engagement', 'testid']) {
  test(`draws, follows the settings and shows the details in Firefox [${layout}]`, async () => {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.route('https://x.com/**', (route) => {
      const url = route.request().url();
      if (url.endsWith('/content.js')) return route.fulfill({ contentType: 'text/javascript', body: script });
      if (url.includes('/graphql/')) return route.fulfill({ json: timeline({ 100: 12345 }) });
      return route.fulfill({ contentType: 'text/html', body: xPage({ posts: post(layout, { id: '100' }), head: '<script src="/content.js"></script>' }) });
    });
    await page.goto('https://x.com/home');
    await page.evaluate(async () => (await fetch('/i/api/graphql/x')).text());
    const cell = page.locator('[data-vk-views]');
    await cell.waitFor();
    assert.equal((await cell.textContent()).trim(), '12.3K');
    await cell.hover();
    await page.locator('[data-vk-card]').waitFor();
    assert.match(await page.locator('[data-vk-card]').textContent(), /12,345 Views/);
    await page.evaluate(() => { document.documentElement.dataset.vkSettings = JSON.stringify({ exact: true, color: '#f91880' }); });
    await page.waitForFunction(() => document.querySelector('[data-vk-views]').textContent.trim() === '12,345');
    await page.mouse.move(0, 0);
    await page.waitForFunction(() => getComputedStyle(document.querySelector('[data-vk-number]')).color === 'rgb(249, 24, 128)');
    assert.deepEqual(errors, []);
    await page.close();
  });
}
