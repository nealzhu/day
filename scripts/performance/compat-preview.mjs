import assert from 'node:assert/strict';
import { join } from 'node:path';
import { chromium, webkit } from 'playwright-core';

const out = process.argv[2];
if (!out) throw new Error('Pass a directory for evidence');
const origin = 'http://127.0.0.1:4632';
let failures = 0;
for (const [engine, launcher] of [['chrome', chromium], ['webkit', webkit]]) {
  const browser = await launcher.launch(engine === 'chrome' ? { channel: 'chrome' } : {});
  for (const mobile of [false, true]) {
    const page = await browser.newPage({
      viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 860 },
      isMobile: mobile, hasTouch: mobile, reducedMotion: 'reduce',
    });
    page.setDefaultTimeout(8500);
    const go = path => page.goto(origin + path, { waitUntil: 'domcontentloaded' });
    async function check(test, fn) {
      try {
        console.log(JSON.stringify({ engine, browser: browser.version(), mobile, test, result: await fn() }));
      } catch (error) {
        failures++;
        console.log(JSON.stringify({ engine, browser: browser.version(), mobile, test, error: String(error) }));
      }
    }
    await check('typography', async () => {
      await go('/posts/lab-markdown/');
      await page.evaluate(() => document.fonts.ready.then(() => true));
      const result = await page.evaluate(() => {
        const title = document.querySelector('.intro h1');
        const prose = document.querySelector('.prose');
        const table = prose.querySelector('table');
        const pre = prose.querySelector('pre');
        const bounds = el => [el.clientWidth, el.scrollWidth, el.getBoundingClientRect().height];
        return { title: title.textContent, titleBounds: bounds(title), table: bounds(table), code: bounds(pre),
          fullWidth: document.documentElement.scrollWidth, viewport: innerWidth, sentence: prose.querySelector('p').textContent,
          font: getComputedStyle(prose).fontFamily, loaded: [...document.fonts].filter(f => f.status === 'loaded').length };
      });
      assert.ok(result.table[0] > 0 && result.code[0] > 0 && result.loaded > 0);
      assert.equal(result.fullWidth, result.viewport);
      if (mobile && engine === 'webkit') await page.screenshot({ path: join(out, 'webkit-markdown.png') });
      return result;
    });
    await check('search-composition-events', async () => {
      await go('/');
      await page.locator('#search-trigger').click();
      const input = page.locator('#search-input');
      await input.evaluate(el => {
        el.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
        el.value = 'Markdown';
        el.dispatchEvent(new InputEvent('input', { bubbles: true, isComposing: true, data: el.value }));
        el.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: el.value }));
      });
      await page.locator('#search-results a[href="/posts/lab-markdown/"]').waitFor();
      return (await page.locator('#search-status').innerText()).trim();
    });
    await check('gallery-focus', async () => {
      await go('/posts/lab-life/');
      const opener = page.locator('[data-gallery-open]').first();
      await opener.focus();
      await opener.press('Enter');
      const modal = page.locator('.image-viewer[open]');
      await modal.waitFor();
      await page.waitForFunction(() => [...document.querySelectorAll('.pswp__img')].some(img => img.naturalWidth > 0));
      await page.keyboard.press('Escape');
      await modal.waitFor({ state: 'detached' });
      assert.ok(await opener.evaluate(el => document.activeElement === el));
      return { imageDecoded: true, focusRestored: true };
    });
    if (mobile) {
      await check('mobile-toc', async () => {
        await go('/posts/lab-markdown/');
        await page.locator('#contents-trigger').tap();
        const panel = page.locator('#article-contents:popover-open');
        await panel.waitFor();
        const link = panel.locator('a[data-heading]').first();
        const href = await link.getAttribute('href');
        await link.tap();
        await page.waitForFunction(href => decodeURIComponent(location.hash) === decodeURIComponent(href), href);
        await panel.waitFor({ state: 'hidden' });
        return { hash: href, closed: true };
      });
    } else {
      await check('immersive-reading', async () => {
        await go('/posts/lab-tech/');
        await page.keyboard.press('i');
        assert.equal(await page.locator('html').getAttribute('data-reading'), '');
        assert.ok(await page.locator('.prose').isVisible());
        await page.keyboard.press('i');
        assert.equal(await page.locator('html').getAttribute('data-reading'), null);
        return { entered: true, exited: true };
      });
      await check('range-and-share-control', async () => {
        await go('/posts/lab-markdown/');
        const p = page.locator('.prose p').nth(1);
        await p.scrollIntoViewIfNeeded();
        const selection = await p.evaluate(el => {
          const range = document.createRange();
          range.selectNodeContents(el);
          getSelection().removeAllRanges();
          getSelection().addRange(range);
          return getSelection().toString();
        });
        assert.ok(selection);
        await page.locator('#share-paragraph').waitFor();
        return { selectionLength: selection.length, controlVisible: true };
      });
    }
    if (engine === 'chrome' && mobile) {
      await check('simulated-two-finger-pinch', async () => {
        await go('/posts/lab-life/');
        const opener = page.locator('[data-gallery-open]').first();
        await opener.tap();
        await page.locator('.pswp--ui-visible').waitFor();
        const image = page.locator('.pswp__item[aria-hidden="false"] img.pswp__img:not(.pswp__img--placeholder)');
        await image.waitFor();
        await image.evaluate(el => el.decode());
        const box = await image.boundingBox();
        const center = [box.x + box.width / 2, box.y + box.height / 2];
        const cdp = await page.context().newCDPSession(page);
        const send = (type, offset) => cdp.send('Input.dispatchTouchEvent', { type,
          touchPoints: offset ? [1, -1].map((side, i) => ({ x: center[0] + side * offset, y: center[1], id: i })) : [],
        });
        const before = box.width;
        await send('touchStart', 24);
        for (const distance of [32, 43, 58, 76, 100]) {
          await send('touchMove', distance);
          await page.evaluate(() => new Promise(resolve => requestAnimationFrame(resolve)));
        }
        await send('touchEnd');
        await page.waitForFunction(before => {
          const el = document.querySelector('.pswp__item[aria-hidden="false"] img.pswp__img:not(.pswp__img--placeholder)');
          return el && el.getBoundingClientRect().width > before * 1.04;
        }, before);
        const after = (await image.boundingBox()).width;
        await page.screenshot({ path: join(out, 'chrome-emulated-pinch.png') });
        return { viewport: [390, 844], before, after };
      });
    }
    await page.context().close();
  }
  await browser.close();
}
if (failures) process.exitCode = 1;
