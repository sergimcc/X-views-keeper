// Renders assets/icon.svg to the PNG sizes the extension needs.
// Usage: node scripts/icons.mjs
import { createRequire } from 'node:module';
import { readFileSync, mkdirSync } from 'node:fs';

const { chromium } = createRequire(import.meta.url)('playwright');
const svg = readFileSync('assets/icon.svg', 'utf8');
mkdirSync('extension/icons', { recursive: true });

const browser = await chromium.launch();
for (const size of [16, 32, 48, 128]) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent(
    `<style>html,body{margin:0;background:transparent}svg{width:${size}px;height:${size}px;display:block}</style>${svg}`
  );
  await page.screenshot({ path: `extension/icons/icon${size}.png`, omitBackground: true });
  await page.close();
}
await browser.close();
console.log('Icons written to extension/icons/');
