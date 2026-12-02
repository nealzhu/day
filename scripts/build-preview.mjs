import { copyFile, cp } from 'node:fs/promises';
import { join } from 'node:path';
import { build } from 'astro';
import { fontDirectory, fontPrefix, fontStylesheet } from './font-assets.mjs';

await build({ mode: 'preview', force: true });
const fonts = join('dist', fontPrefix);
await cp(fontDirectory, fonts, { recursive: true });
await copyFile(join(fontDirectory, 'faces.css'), join(fonts, fontStylesheet));
