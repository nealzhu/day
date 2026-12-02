// From the repo root: node docs/acceptance/m6/tools/pwa-fixtures.mjs /tmp/qians-m64
import { spawnSync } from 'node:child_process';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { article, copySiteFixture } from '../../../../tests/fixtures.mjs';

if (!process.argv[2]) throw new Error('Pass an empty fixture directory');
const work = resolve(process.argv[2]);
const site = 'http://localhost:37640';
const cdn = 'http://localhost:37641';
const baseline = 'e48e406';

function run(cwd, command, args, env = {}) {
  const result = spawnSync(command, args, { cwd, env: { ...process.env, ...env }, stdio: 'inherit' });
  if (result.status !== 0) throw new Error(`${command} failed`, { cause: result.error });
}

async function edit(root, file, change) {
  const path = join(root, file);
  const source = await readFile(path, 'utf8');
  await writeFile(path, change(source));
}

for (const release of ['base', 'candidate', 'A', 'B', 'retire']) {
  const project = join(work, release);
  await mkdir(project, { recursive: true });
  await copySiteFixture(project);
  if (release === 'base') {
    // Use the parent release source for the performance comparison, with the same test CDN.
    for (const file of ['src/layouts/Site.astro', 'src/components/Comments.astro',
      'src/components/SiteSearch.astro', 'src/components/ImageGallery.astro',
      'src/components/PostList.astro', 'astro.config.mjs', 'scripts/search-index.mjs', 'public/_headers']) {
      const result = spawnSync('git', ['show', `${baseline}:${file}`], { encoding: 'utf8' });
      if (result.status !== 0) throw new Error(result.stderr);
      await writeFile(join(project, file), result.stdout);
    }
  }
  await edit(project, 'scripts/font-assets.mjs', source => source.replace('https://site-cdn.qians.day', cdn));
  await edit(project, 'src/lib/comments.ts', source => source
    .replace('https://qians.day', site).replace('https://giscus.app', cdn));
  if (release !== 'base') {
    await edit(project, 'src/pwa/sw.ts', source => source.replace('https://site-cdn.qians.day', cdn));
  }
  if (['A', 'B', 'retire'].includes(release)) {
    const posts = join(project, 'src/content/posts');
    const media = 'test-27e984fd8dc5.webp';
    const paragraphs = '本文验证慢速与断网情况下的技术文章阅读、代码段、图片和文章目录。'.repeat(16);
    const long = await article(posts, 'm64-long', { title: '离线技术长文', publishedAt: '2026-12-02' },
      `唯一测试词 offlinecanary。\n\n![开头图片](./assets/${media})\n\n` +
      Array.from({ length: 18 }, (_, index) => `## 第 ${index + 1} 节\n\n${paragraphs}\n\n\`\`\`js\nconsole.log(${index});\n\`\`\`\n\n`).join('') +
      '![尚未加载的文末图片](./assets/card-placeholder-ffdf4a3ffd68.webp)');
    await mkdir(join(long, 'assets'));
    await copyFile(join(posts, '01K00000000000000000000000', 'assets', media), join(long, 'assets', media));
    await copyFile('media/site/card-placeholder.webp', join(long, 'assets/card-placeholder-ffdf4a3ffd68.webp'));
  }
  if (release === 'B') {
    await article(join(project, 'src/content/posts'), 'm64-new-article', { slug: 'm64-new',
      title: 'B 版新增文章', publishedAt: '2026-12-03',
    }, 'deploycanary 唯一更新内容。');
    await edit(project, 'src/lib/image-viewer.ts', source => source.replace("dialog.className = 'image-viewer';", "dialog.className = 'image-viewer';\n  dialog.dataset.release = 'B';"));
  }
  run(project, process.execPath, [resolve('node_modules/astro/astro.js'), 'build', '--force'], { MEDIA_BASE_URL: cdn, QIANS_PWA_DISABLE: release === 'retire' ? '1' : '0' });
}
