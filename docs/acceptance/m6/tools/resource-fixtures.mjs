// Run from the repo root. Isolated article sets, including downloadable covers.
import { copyFile, mkdir, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { article } from '../../../../tests/fixtures.mjs';
import { cardPlaceholderFile, cardPlaceholderKey } from '../../../../scripts/card-placeholder.mjs';
import { buildSamplePreview } from '../../../m4.2/preview.mjs';

const { values } = parseArgs({ options: { work: { type: 'string' }, source: { type: 'string' }, sizes: { type: 'string', default: '2,9,30,100' } } });
if (!values.work) throw new Error('Pass --work with a new scratch directory');
const work = resolve(values.work);
if (values.source) process.chdir(values.source);
const corpus = (await readFile('docs/acceptance/m6/font-corpus/training.txt', 'utf8')).match(/\p{Script=Han}+/gu);
const coverName = cardPlaceholderKey.split('/').at(-1);

async function addArticles(posts, count) {
  for (let index = 0; index < count; index++) {
    const id = 'm63-archive-' + String(index + 1).padStart(3, '0');
    const title = corpus[(index * 31) % corpus.length].slice(0, 19) + ' · ' + (index + 1);
    const description = corpus.slice(index % (corpus.length - 4), index % (corpus.length - 4) + 4).join('，');
    const date = new Date(Date.UTC(2026, 9, 31 - index)).toISOString().slice(0, 10);
    const withCover = index % 4 !== 0;
    const image = withCover ? `\n\n![归档规模测试图](./assets/${coverName})` : '';
    const directory = await article(posts, id, { title, publishedAt: date, description }, description + image);
    if (withCover) {
      await mkdir(join(directory, 'assets'));
      await copyFile(cardPlaceholderFile, join(directory, 'assets', coverName));
    }
  }
}

for (const size of values.sizes.split(',').map(Number)) {
  if (![2, 9, 30, 100].includes(size)) throw new Error('Expected size 2, 9, 30 or 100');
  const project = join(work, 'site-' + size);
  await mkdir(project, { recursive: true });
  await buildSamplePreview(project, {
    samples: size >= 9,
    extraPosts: size >= 9 ? 'docs/acceptance/m6/font-heldout' : undefined,
    beforeBuild: size > 9 ? posts => addArticles(posts, size - 9) : undefined,
  });
  const html = await readFile(join(project, 'dist/index.html'), 'utf8');
  if ([...html.matchAll(/<li data-archive-entry=/g)].length !== size) throw new Error('Unexpected archive count: ' + size);
}
