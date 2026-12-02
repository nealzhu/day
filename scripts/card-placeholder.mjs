import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { imageMetadata } from 'astro/assets/utils';

export const cardPlaceholderFile = 'media/site/card-placeholder.webp';
const bytes = readFileSync(cardPlaceholderFile);
const digest = createHash('sha256').update(bytes).digest('hex').slice(0, 12);
const { width, height } = await imageMetadata(bytes, cardPlaceholderFile);
export const cardPlaceholderSize = { width, height };
export const cardPlaceholderKey = `site/card-placeholder-${digest}.webp`;
