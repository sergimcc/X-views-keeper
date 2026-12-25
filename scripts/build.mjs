// Builds the extension and the userscript from src/viewkeeper.js.
// Usage: node scripts/build.mjs [--zip]
import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';

const src = readFileSync('src/viewkeeper.js', 'utf8');
const manifest = JSON.parse(readFileSync('extension/manifest.json', 'utf8'));
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const { version } = manifest;

if (pkg.version !== version) {
  throw new Error(`Version mismatch: package.json ${pkg.version} vs manifest.json ${version}`);
}

writeFileSync('extension/content.js', src);
// The MIT license has to travel with every copy, the packaged extension included.
writeFileSync('extension/LICENSE', readFileSync('LICENSE'));

// Update links only exist once manifest.json has a homepage_url (the GitHub repository).
const home = manifest.homepage_url;
const raw = home && home.replace('github.com', 'raw.githubusercontent.com') + '/main/userscript/viewkeeper.user.js';
const links = home ? `// @homepageURL  ${home}\n// @downloadURL  ${raw}\n// @updateURL    ${raw}\n` : '';

const header = `// ==UserScript==
// @name         ViewKeeper
// @namespace    viewkeeper
// @version      ${version}
// @description  ${pkg.description}
// @author       ViewKeeper contributors (based on Tweet Views Back by markyy8)
${links}// @match        https://x.com/*
// @match        https://twitter.com/*
// @match        https://pro.x.com/*
// @run-at       document-start
// @inject-into  page
// @grant        none
// @license      MIT
// ==/UserScript==

`;
mkdirSync('userscript', { recursive: true });
writeFileSync('userscript/viewkeeper.user.js', header + src);
console.log(`Built v${version}: extension/content.js, userscript/viewkeeper.user.js`);

// Everything the packaged extension needs (keep in sync with manifest.json).
const EXTENSION_FILES = ['manifest.json', 'content.js', 'toggle.js', 'background.js', 'popup.html', 'popup.js', '_locales', 'icons', 'LICENSE'];

if (process.argv.includes('--zip')) {
  mkdirSync('dist', { recursive: true });
  const out = resolve(`dist/viewkeeper-${version}.zip`);
  rmSync(out, { force: true });
  if (process.platform === 'win32') {
    // Windows' own bsdtar writes .zip files; GNU tar (Git Bash) cannot.
    const tar = `${process.env.SystemRoot}\\System32\\tar.exe`;
    execFileSync(tar, ['-a', '-c', '-f', out, ...EXTENSION_FILES], { cwd: 'extension', stdio: 'inherit' });
  } else {
    execFileSync('zip', ['-r', '-q', out, ...EXTENSION_FILES], { cwd: 'extension', stdio: 'inherit' });
  }
  console.log(`Packed ${out}`);
}
