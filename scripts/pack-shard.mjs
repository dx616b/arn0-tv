// Packs shards/<name>/ into dist/<name>-<version>.vplugin, the one-file bundle Vetro installs:
// { format: 'vetro-plugin', version: 1, manifest, files: { name: text } }.
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const name = process.argv[2] || 'arn0-screen-off';
const dir = join(root, 'shards', name);
const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
const files = {};
for (const file of readdirSync(dir).sort()) {
    if (file === 'manifest.json') continue;
    files[file] = readFileSync(join(dir, file), 'utf8');
}
const out = join(root, 'dist', `${manifest.id}-${manifest.version}.vplugin`);
mkdirSync(join(root, 'dist'), { recursive: true });
writeFileSync(out, JSON.stringify({ format: 'vetro-plugin', version: 1, manifest, files }));
console.log('Packed ' + out);
