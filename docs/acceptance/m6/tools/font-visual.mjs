// Sample actual Chrome glyphs and unchanged typography on the isolated M6.2 fixture.
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright-core';
import { profiles } from './config.mjs';
import { renderedFonts, settle } from './instrument.mjs';

const { values: { origin, out, visibility } } = parseArgs({ options: {
  origin: { type: 'string' }, out: { type: 'string' }, visibility: { type: 'boolean' },
} });
if (!out || !/^http:\/\/localhost:\d+$/.test(origin ?? '')) throw new Error('Pass a loopback --origin and --out');
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome' });
const tests = [];
try {
  if (visibility) {
    for (const name of ['display-none', 'visibility-hidden', 'opacity-zero', 'outside-viewport', 'content-visibility-auto']) {
      for (let sample = 1; sample <= 5; sample++) {
        const page = await browser.newPage({ viewport: profiles.mobile });
        const requests = [];
        page.on('request', request => { if (request.resourceType() === 'font') requests.push(request.url()); });
        await page.goto(origin + '/__font-probe/' + name);
        await settle(page);
        const initial = [...requests];
        const geometry = await page.locator('#probe').evaluate(p => ({ top: p.getBoundingClientRect().top, viewport: innerHeight }));
        const state = () => page.evaluate(() => [...document.fonts].filter(face => face.status === 'loaded').length);
        const before = await state();
        await page.locator('#probe').evaluate(p => {
          p.style.cssText = "font-family:'Day Reading'";
          p.getBoundingClientRect();
        });
        await page.waitForFunction(() => [...document.fonts].some(face => face.status === 'loaded'));
        await settle(page);
        const after = await state();
        if (!after || !requests.length) throw new Error(`Visibility control did not load its font for ${name}`);
        tests.push({ name, sample, before, after, geometry, initial, requests });
        await page.close();
      }
    }
  } else {
    for (const [device, viewport] of Object.entries(profiles)) {
      for (const colorScheme of ['light', 'dark']) {
        const context = await browser.newContext({ viewport, colorScheme, reducedMotion: 'reduce',
          deviceScaleFactor: 1, hasTouch: viewport.hasTouch, isMobile: viewport.isMobile });
        const page = await context.newPage();
        const cdp = await context.newCDPSession(page);
        await cdp.send('DOM.enable');
        await cdp.send('CSS.enable');
        try {
          for (const [role, path] of [['cards', '/'], ['tech', '/posts/lab-tech/'], ['rare', '/posts/m62-estuary/'], ['search', '/']]) {
            const response = await page.goto(origin + path);
            if (!response?.ok()) throw new Error(`${path} HTTP ${response?.status()}`);
            if (role === 'search') {
              await page.locator('#search-trigger').click();
              await page.locator('#search-input').fill('珪璋潮汐校记');
              await page.locator('#search-results a[href="/posts/m62-estuary/"]').waitFor({ timeout: 10000 });
            }
            await settle(page);
            const selector = role === 'search' ? '#search-results a[href="/posts/m62-estuary/"]' : '.prose p:nth-of-type(2)';
            const { root } = await cdp.send('DOM.getDocument', { depth: 0 });
            const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector });
            const extra = nodeId ? (await cdp.send('CSS.getPlatformFontsForNode', { nodeId })).fonts : [];
            const layout = await page.evaluate(selector => {
              const nodes = ['.brand', 'h1', '.prose p', '.prose pre', selector];
              return { overflow: document.documentElement.scrollWidth - innerWidth,
                height: document.documentElement.scrollHeight, boxes: Object.fromEntries(nodes.flatMap(name => {
                  const el = document.querySelector(name);
                  if (!el) return [];
                  const { width, height, top } = el.getBoundingClientRect();
                  const style = getComputedStyle(el);
                  return [[name, { width, height, top, family: style.fontFamily, size: style.fontSize, lineHeight: style.lineHeight }]];
                })) };
            }, selector);
            const png = `${device}-${colorScheme}-${role}.png`;
            await page.screenshot({ path: join(out, png), animations: 'disabled' });
            const graphemes = role === 'rare' ? await page.evaluate(() => {
              const node = [...document.querySelectorAll('.prose p')].find(p => p.textContent.includes('Ångström')).firstChild;
              const segments = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
              return Array.from(segments.segment(node.textContent), ({ segment, index }) => {
                const range = document.createRange();
                range.setStart(node, index);
                range.setEnd(node, index + segment.length);
                const { x, y, width } = range.getBoundingClientRect();
                return { segment, x, y, width };
              });
            }) : undefined;
            tests.push({ device, colorScheme, role, layout, fonts: await renderedFonts(cdp), extra, graphemes, screenshot: png });
          }
        } finally {
          await context.close();
        }
      }
    }
  }
} finally {
  await browser.close();
}
await writeFile(join(out, 'checks.json'), JSON.stringify(tests, null, 2) + '\n');
