import { createHash } from 'node:crypto';
import { copyFile, cp, mkdir, readFile, readdir, rename, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { close, createIndex } from 'pagefind';

export const searchIndex = {
  name: 'pagefind',
  hooks: {
    'astro:build:done': async ({ dir, logger }) => {
      try {
        const { index, errors } = await createIndex();
        if (!index || errors.length) throw new Error(errors.join('\n'));

        const site = fileURLToPath(dir);
        const added = await index.addDirectory({ path: site, glob: 'posts/*/index.html' });
        if (added.errors.length) throw new Error(added.errors.join('\n'));

        const outputPath = join(site, 'pagefind');
        const written = await index.writeFiles({ outputPath });
        if (written.errors.length) throw new Error(written.errors.join('\n'));
        // The search dialog only uses the API runtime and its index.
        const files = await readdir(outputPath);
        const unused = files.filter(name => /^pagefind-(?:(?:component-|modular-)?ui\.(?:js|css)|highlight\.js)$/.test(name));
        await Promise.all(unused.map(name => unlink(join(outputPath, name))));
        await copyFile(new URL('../LICENSE/LICENSE', import.meta.resolve('pagefind')), join(outputPath, 'LICENSE.txt'));
        // Pin runtime, manifest and lazy index files to one snapshot. Keep the stable
        // legacy endpoints for tabs that were opened before this release protocol.
        const hash = createHash('sha256');
        for (const name of (await readdir(outputPath, { recursive: true, withFileTypes: true }))
          .filter(item => item.isFile()).map(item => join(item.parentPath.slice(outputPath.length), item.name)).sort()) {
          hash.update(JSON.stringify([name, createHash('sha256').update(await readFile(join(outputPath, name))).digest('hex')]));
        }
        const revision = hash.digest('hex').slice(0, 20);
        const snapshot = join(site, '.pagefind-release');
        await cp(outputPath, snapshot, { recursive: true });
        await mkdir(join(outputPath, 'releases'));
        await rename(snapshot, join(outputPath, 'releases', revision));
        await writeFile(join(outputPath, 'release.json'), JSON.stringify({ revision }));
        logger.info(`Built search index from ${added.page_count} article pages.`);
      } finally {
        await close();
      }
    },
  },
};
