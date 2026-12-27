// Wrangler runs this in the deployment checkout before uploading dist.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const dist = fileURLToPath(new URL('../dist/', import.meta.url));
const worker = join(dist, 'sw.js');
const source = readFileSync(worker, 'utf8');
const block = /\/\/ begin offline bundle\n[\s\S]*?\/\/ end offline bundle/;
if (!block.test(source)) throw new Error('Missing offline bundle markers in dist/sw.js');

// Exclude the previous generated block so a second build is identical.
const hash = createHash('sha256').update(source.replace(block, ''));
const files = readdirSync(dist, {recursive: true, encoding: 'utf8'})
  .map(path => path.split(sep).join('/'))
  .filter(path => path !== 'sw.js' && /\.(html|css|js|webmanifest|woff2|png|webp|svg)$/.test(path))
  .sort();

if (!files.includes('index.html')) throw new Error('Missing dist/index.html');
const urls = ['./'];
for (const path of files) {
  const bytes = readFileSync(join(dist, path));
  hash.update(JSON.stringify([path, bytes.length])).update(bytes);
  urls.push('./' + path.split('/').map(encodeURIComponent).join('/'));
}

const version = hash.digest('hex').slice(0, 24);
const bundle = [
  '// begin offline bundle',
  "const cacheName = prefix + '" + version + "';",
  'const files = ' + JSON.stringify(urls, null, 2) + ';',
  '// end offline bundle'
].join('\n');
writeFileSync(worker, source.replace(block, () => bundle));
console.log('PokoBeep offline cache', version);
