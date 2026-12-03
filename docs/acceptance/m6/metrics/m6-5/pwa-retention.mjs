import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium, webkit } from 'playwright-core';
import { fontDirectory, fontPrefix } from '../../../../../scripts/font-assets.mjs';

const fixture = process.argv[2];
const engine = process.argv[3] ?? 'chrome';
if (!fixture || fixture === '/') throw new Error('Pass a disposable directory made by pwa-fixtures.mjs');
const site = 'http://localhost:37640';
const cdn = 'http://localhost:37641';
const profile = await mkdtemp(join(tmpdir(), 'qians-m65-retention-'));
const log = data => console.log(JSON.stringify({ at: new Date().toISOString(), engine, ...data }));
const open = () => engine === 'webkit' ? webkit.launchPersistentContext(profile) :
  chromium.launchPersistentContext(profile, { channel: 'chrome' });
const state = async (fault = '', release = 'A') => {
  const response = await fetch(site + '/__fixture/control?' + new URLSearchParams({ release, fault }), { method: 'POST' });
  assert.ok(response.ok);
};
const declared = [32, 72, 192, 32, 6];
const names = ['html', 'assets', 'fonts', 'images', 'font-css'];
const cacheName = kind => 'qians-pwa-' + kind + '-v1';
const html = n => '/posts/m65-retention-' + n + '/';
const asset = n => '/_astro/m65-retention.' + n.toString(16).padStart(8, '0') + '.css';
const image = n => cdn + '/posts/m65-retention-' + n + '/test-27e984fd8dc5.webp';
const css = n => cdn + '/' + fontPrefix + '/faces.' + n.toString(16).padStart(16, '0') + '.css';

const snapshot = (page, name) => page.evaluate(async name => {
  const keys = await (await caches.open(name)).keys();
  return keys.map(item => item.url);
}, cacheName(name));

const inventory = (page, name) => page.evaluate(async name => {
  const store = await caches.open(name);
  const db = await new Promise((resolve, reject) => {
    const request = indexedDB.open('workbox-expiration');
    request.onsuccess = () => resolve(request.result);
    request.onerror = reject;
  });
  try {
    const entries = await new Promise((resolve, reject) => {
      const request = db.transaction('cache-entries').objectStore('cache-entries').getAll();
      request.onsuccess = () => resolve(request.result.filter(entry => entry.cacheName === name));
      request.onerror = reject;
    });
    const recorded = new Set(entries.map(entry => entry.url));
    const unmanaged = [];
    for (const key of await store.keys()) {
      if (recorded.has(key.url)) continue;
      const safe = await store.match(key.url, { ignoreVary: true });
      unmanaged.push({ url: key.url, vary: safe?.headers.get('vary'), byUrl: !!(await store.match(key.url)),
        byRequest: !!(await store.match(key)), ignoringVary: !!safe, originHeader: key.headers.has('origin') });
    }
    return { recorded: entries.length, unmanaged };
  } finally {
    db.close();
  }
}, cacheName(name));

async function until(page, name, expected, last, first) {
  let stableSince = 0;
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    const keys = await snapshot(page, name);
    if (keys.length === expected && keys.includes(last) && !keys.includes(first)) {
      stableSince ||= Date.now();
      if (Date.now() - stableSince >= 400) return keys;
    } else stableSince = 0;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error(`${name}: did not settle at ${expected} entries, ${first} should be absent`);
}

async function waitFor(page, predicate, arg) {
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    if (await page.evaluate(predicate, arg)) return;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error('Timed out checking ' + predicate);
}

const dist = join(resolve(fixture), 'A', 'dist');
const fontNames = (await readdir(fontDirectory)).filter(name => name.endsWith('.woff2')).sort().slice(0, 199);
assert.equal(fontNames.length, 199);
for (let n = 0; n <= 36; n++) {
  const dir = join(dist, html(n));
  await mkdir(dir);
  await writeFile(join(dir, 'index.html'), '<meta charset="utf-8"><title>保留验收 ' + n + '</title><h1>离线保留 ' + n + '</h1>');
}
for (let n = 0; n <= 76; n++) await writeFile(join(dist, asset(n)), 'html { --m65-probe: ' + n + ' }');
const tests = [
  Array.from({ length: 36 }, (_, n) => site + html(n)),
  Array.from({ length: 76 }, (_, n) => site + asset(n)),
  fontNames.slice(0, -1).map(name => cdn + '/' + fontPrefix + '/' + name),
  Array.from({ length: 36 }, (_, n) => image(n)),
  Array.from({ length: 8 }, (_, n) => css(n)),
];
const fresh = [site + html(36), site + asset(76), cdn + '/' + fontPrefix + '/' + fontNames.at(-1), image(36), css(8)];
let context;
try {
  await state();
  context = await open();
  const page = context.pages()[0];
  const nav = { waitUntil: 'domcontentloaded', timeout: 12000 };
  await page.goto(site, nav);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.goto(site, nav);
  assert.equal(await page.evaluate(() => !!navigator.serviceWorker.controller), true);

  for (const [i, kind] of names.entries()) {
    const urls = tests[i];
    const before = await snapshot(page, kind);
    const errors = [];
    for (const url of urls) {
      try {
        if (kind === 'html') {
          assert.equal((await page.goto(url, nav)).status(), 200);
        } else {
          await page.evaluate(async ({ url, kind }) => {
            if (kind === 'fonts') {
              await new FontFace('Retention', 'url(' + url + ')').load();
              return;
            }
            const el = document.createElement(kind === 'images' ? 'img' : 'link');
            if (kind === 'images') el.src = url;
            else {
              el.rel = 'stylesheet';
              if (kind === 'font-css') el.crossOrigin = 'anonymous';
              el.href = url;
            }
            try {
              await new Promise((resolve, reject) => {
                el.onload = resolve;
                el.onerror = () => reject(new Error('resource failure ' + url));
                document.head.append(el);
              });
            } finally {
              el.remove();
            }
          }, { url, kind });
        }
      } catch (error) {
        errors.push({ url, error: String(error) });
      }
    }
    let after;
    try {
      after = await until(page, kind, declared[i], urls.at(-1), urls[0]);
    } finally {
      log({ test: 'capacity', kind, limit: declared[i], requested: urls.length, before,
        keys: after ?? await snapshot(page, kind), errors,
        ...(after ? {} : { inventory: await inventory(page, kind) }) });
    }
    assert.deepEqual(errors, []);
  }

  // Backdate one actual record per cache in this isolated profile. Leave the wire Date
  // untouched. A fresh write or cached use should run the real Workbox eviction.
  const aged = Object.fromEntries(await Promise.all(names.map(async (kind, i) =>
    [cacheName(kind), tests[i].at(-2)])));
  const changed = await page.evaluate(async aged => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('workbox-expiration');
      request.onsuccess = () => resolve(request.result);
      request.onerror = reject;
    });
    try {
      return await new Promise((resolve, reject) => {
        const tx = db.transaction('cache-entries', 'readwrite');
        const cursor = tx.objectStore('cache-entries').openCursor();
        const changed = [];
        tx.oncomplete = () => resolve(changed);
        tx.onerror = reject;
        cursor.onsuccess = () => {
          const row = cursor.result;
          if (!row) return;
          if (aged[row.value.cacheName] === row.value.url) {
            const days = ['qians-pwa-html-v1', 'qians-pwa-images-v1'].includes(row.value.cacheName) ? 31 : 46;
            row.update({ ...row.value, timestamp: Date.now() - days * 86400000 });
            changed.push({ cache: row.value.cacheName, url: row.value.url, days });
          }
          row.continue();
        };
      });
    } finally {
      db.close();
    }
  }, aged);
  log({ test: 'backdated', changed });
  assert.equal(changed.length, names.length);
  await page.goto(fresh[0], nav);
  await page.evaluate(async ([asset, font, image, css]) => {
    // Insert actual resource types, so the requests hit the same worker routes.
    const add = (tag, url, cors = false) => new Promise((resolve, reject) => {
      const el = document.createElement(tag);
      if (tag === 'img') el.src = url;
      else {
        el.href = url;
        el.rel = 'stylesheet';
        if (cors) el.crossOrigin = 'anonymous';
      }
      el.onload = resolve;
      el.onerror = reject;
      document.head.append(el);
    });
    await Promise.all([add('link', asset), new FontFace('Retention', 'url(' + font + ')').load(),
      add('img', image), add('link', css, true)]);
  }, fresh.slice(1));
  for (const [i, kind] of names.entries()) {
    const urls = tests[i];
    const keys = await until(page, kind, declared[i], fresh[i], urls.at(-2));
    log({ test: 'age-trigger-evicted', kind, url: urls.at(-2), retained: keys.length });
  }

  await context.close();
  context = await open();
  assert.equal(await context.pages()[0].url(), 'about:blank');
  const revisited = context.pages()[0];
  await state('offline');
  await context.setOffline(true);
  const retained = await revisited.goto(tests[0].at(-1), nav);
  assert.equal(retained.status(), 200);
  assert.match(await revisited.locator('h1').textContent(), /离线保留 35/);
  const expired = await revisited.goto(tests[0].at(-2), nav);
  assert.equal(expired.status(), 503);
  log({ test: 'offline-after-close', retained: retained.status(), expired: expired.status() });
  await revisited.evaluate(async () => Promise.all((await caches.keys()).map(name => caches.delete(name))));
  const missing = await revisited.goto(tests[0].at(-1), nav);
  assert.equal(missing.status(), 503);
  await state();
  await context.setOffline(false);
  assert.equal((await revisited.goto(tests[0].at(-1), nav)).status(), 200);
  await waitFor(revisited, path => caches.match(path).then(result => result?.ok), tests[0].at(-1));
  log({ test: 'cleared-then-recovered', afterClear: missing.status(), afterOnline: 200 });

  if (process.argv.includes('--upgrade')) {
    // Both responses start as valid CSS/font cache hits. Remove just one timestamp to
    // represent an eviction that recorded a deletion without removing the response.
    const [orphan, valid] = tests[2].slice(-2);
    await revisited.evaluate(async urls => {
      for (const url of urls) await new FontFace('Upgrade', 'url(' + url + ')').load();
    }, [orphan, valid]);
    const removeRecord = () => revisited.evaluate(async url => {
      const db = await new Promise((resolve, reject) => {
        const request = indexedDB.open('workbox-expiration');
        request.onsuccess = () => resolve(request.result);
        request.onerror = reject;
      });
      try {
        return await new Promise((resolve, reject) => {
          const tx = db.transaction('cache-entries', 'readwrite');
          let found = false;
          tx.oncomplete = () => resolve(found);
          tx.onerror = reject;
          const cursor = tx.objectStore('cache-entries').openCursor();
          cursor.onsuccess = () => {
            const current = cursor.result;
            if (!current) return;
            if (current.value.cacheName === 'qians-pwa-fonts-v1' && current.value.url === url) {
              current.delete();
              found = true;
            } else current.continue();
          };
        });
      } finally {
        db.close();
      }
    }, orphan);
    await waitFor(revisited, async urls => {
      const cache = await caches.open('qians-pwa-fonts-v1');
      return (await cache.keys()).filter(key => urls.includes(key.url)).length === urls.length;
    }, [orphan, valid]);
    assert.equal(await removeRecord(), true);
    await revisited.evaluate(() => caches.open('unrelated-test'));
    const before = await inventory(revisited, 'fonts');
    assert.equal(before.unmanaged.some(item => item.url === orphan), true);
    await state('', 'B');
    await revisited.evaluate(() => navigator.serviceWorker.getRegistration().then(reg => reg.update()));
    await waitFor(revisited, () => navigator.serviceWorker.getRegistration().then(reg => reg?.waiting?.state === 'installed'));
    // Leave a blank tab so Chromium can activate B with no controlled clients.
    const blank = await context.newPage();
    await revisited.close();
    let updated;
    for (let attempt = 0; attempt < 20; attempt++) {
      const trial = await context.newPage();
      await trial.goto(site, nav);
      const isActivated = await trial.evaluate(async () => {
        const reg = await navigator.serviceWorker.getRegistration();
        return navigator.serviceWorker.controller?.state === 'activated' && !reg?.waiting;
      });
      if (isActivated) {
        updated = trial;
        break;
      }
      await trial.close();
      await new Promise(resolve => setTimeout(resolve, 350));
    }
    assert.ok(updated, 'B should activate after the old controlled tabs close');
    await blank.close();
    await waitFor(updated, async url => {
      const cache = await caches.open('qians-pwa-fonts-v1');
      return !(await cache.match(url, { ignoreVary: true }));
    }, orphan);
    const after = await snapshot(updated, 'fonts');
    assert.ok(!after.includes(orphan));
    assert.ok(after.includes(valid));
    assert.ok(await updated.evaluate(() => caches.has('unrelated-test')));
    log({ test: 'activation-repairs-orphan', orphan, valid, before, after, unrelatedCachePreserved: true });
  }
} catch (error) {
  log({ test: 'error', error: String(error), stack: error.stack });
  process.exitCode = 1;
} finally {
  await state();
  await context?.close();
  await rm(profile, { recursive: true, force: true });
  await Promise.all(Array.from({ length: 37 }, (_, n) => rm(join(dist, html(n)), { recursive: true })));
  await Promise.all(Array.from({ length: 77 }, (_, n) => rm(join(dist, asset(n)))));
}
