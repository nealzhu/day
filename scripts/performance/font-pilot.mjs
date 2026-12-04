// Run from the repository root with scripts/performance/preview.mjs serving the fixtures.
import { readFile, readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { gzipSync } from 'node:zlib';
import { chromium } from 'playwright-core';
import { fontDirectory, fontPrefix, fontStylesheet } from '../font-assets.mjs';
import { origins, profiles } from './config.mjs';

const { values: { candidate, baseline, desktop } } = parseArgs({ options: {
  candidate: { type: 'string' }, baseline: { type: 'string' }, desktop: { type: 'boolean' },
} });
const { width, height, hasTouch, isMobile } = profiles[desktop ? 'desktop' : 'mobile'];
const paths = ['/', '/posts/m2-smoke-test/', '/posts/m2-smoke-no-image-test/',
  '/posts/lab-tech/', '/posts/lab-life/', '/posts/lab-essay/', '/posts/lab-markdown/'];
const prefix = `${origins.local}/${fontPrefix}/`;
const source = baseline ?? fontDirectory;
const styles = await readFile(join(candidate ?? source, 'faces.css'));
const candidateFiles = new Set(candidate ? await readdir(candidate) : []);
const assetPath = name => join(candidateFiles.has(name) ? candidate : source, name);
const results = {};
const browser = await chromium.launch({ channel: 'chrome' });

try {
  for (const path of paths) {
    const context = await browser.newContext({ viewport: { width, height }, hasTouch, isMobile });
    try {
      const page = await context.newPage();
      if (candidate || baseline) {
        await page.route(`${prefix}*`, async route => {
          const name = route.request().url().slice(prefix.length);
          if (name === 'faces.css' || name === fontStylesheet) return route.fulfill({ contentType: 'text/css', body: styles });
          if (!/^[a-f0-9]{20}\.woff2$/.test(name) || (!baseline && !candidateFiles.has(name))) return route.continue();
          return route.fulfill({ contentType: 'font/woff2', body: await readFile(assetPath(name)) });
        });
      }
      const requested = new Set();
      const failed = [];
      page.on('request', request => {
        const url = request.url();
        if (url.startsWith(prefix) && url.endsWith('.woff2')) requested.add(url.slice(prefix.length));
      });
      page.on('requestfailed', request => {
        if (request.url().startsWith(prefix)) failed.push(request.url());
      });
      const response = await page.goto(`${origins.local}${path}`);
      if (!response?.ok()) throw new Error(`${path}: HTTP ${response?.status()}`);
      const dom = await page.evaluate(async () => {
        await document.fonts.ready;
        const codepoints = new Set();
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        while (walker.nextNode()) {
          const node = walker.currentNode;
          const style = getComputedStyle(node.parentElement);
          if (!style.fontFamily.includes('Day Reading') || style.visibility !== 'visible' || !node.textContent.trim()) continue;
          const range = document.createRange();
          range.selectNodeContents(node);
          if (!range.getClientRects().length) continue;
          for (const char of node.textContent) codepoints.add(char.codePointAt(0));
        }
        return { codepoints: [...codepoints].sort((a, b) => a - b),
          height: document.documentElement.scrollHeight,
          fontErrors: [...document.fonts].filter(font => font.status === 'error').length };
      });
      const cdp = await context.newCDPSession(page);
      await cdp.send('DOM.enable');
      await cdp.send('CSS.enable');
      const { root } = await cdp.send('DOM.getDocument');
      const glyphs = {};
      for (const selector of ['.brand', '.prose > p', '.prose pre']) {
        const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector });
        if (nodeId) {
          const { fonts } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId });
          glyphs[selector] = fonts.map(font => [font.postScriptName, font.glyphCount]).sort();
        }
      }
      const downloads = {};
      for (const name of [...requested].sort()) {
        downloads[name] = (await stat(assetPath(name))).size;
      }
      if (!requested.size || dom.fontErrors || failed.length) throw new Error(`${path}: missing font downloads or errors ${failed.join(', ')}`);
      results[path] = { ...dom, glyphs, downloads,
        woff2Bytes: Object.values(downloads).reduce((total, bytes) => total + bytes, 0),
        cssGzipBytes: gzipSync(styles).length };
    } finally {
      await context.close();
    }
  }
} finally {
  await browser.close();
}
console.log(JSON.stringify(results, null, 2));
