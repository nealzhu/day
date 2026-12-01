import { parseArgs } from 'node:util';
import { comments } from '../src/lib/comments.ts';
import { fontCdn, fontManifest } from './font-assets.mjs';
import { productionOrigin, verifyFontDelivery } from './verify-font-delivery.mjs';

const { values } = parseArgs({ options: { comments: { type: 'boolean' } } });
const origin = values.comments ? comments.providerOrigin : productionOrigin;
const assets = await fontManifest();
await verifyFontDelivery(assets, fontCdn, origin);
console.log(`Verified bytes, content types, cache policy and CORS for ${origin} across ${assets.length} CDN font assets.`);
