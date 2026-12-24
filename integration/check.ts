import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { run, smoke, verifySnapshot } from './verify.ts';

const [, , path, mode, source] = process.argv;
const root = resolve(path);
const parents = (await readdir(root)).filter(name => name.endsWith('.app'));
assert.equal(parents.length, 1);
const parent = join(root, parents[0], 'Contents');
const id = (await run('plutil', ['-extract', 'CFBundleIdentifier', 'raw', join(parent, 'Info.plist')])).stdout.trim();
const installed = join(root, 'Apps');
const apps = verifySnapshot(
  await readFile(join(installed, 'catalog.json'), 'utf8'),
  await readFile(mode === '--expected' ? source : join(parent, 'Resources/apps.json'), 'utf8'),
  await readFile(join(installed, 'shims.json'), 'utf8'), await readdir(installed), id);
const loaders = [];
for (const app of apps) {
  const leaf = join(installed, `${app.name}.app`);
  await run('codesign', ['--verify', '--strict', leaf]);
  const info = join(leaf, 'Contents/Info.plist');
  assert.equal((await run('plutil', ['-extract', 'PippiParentBundleIdentifier', 'raw', info])).stdout.trim(), id);
  const loader = join(leaf, 'Contents/MacOS/PippiLoader');
  const result = await run(loader, ['--inspect']);
  assert.equal(result.stdout.trim(), `${app.name} | ${app.id} | ${id}.app.${app.bundleSuffix}`);
  loaders.push(loader);
}
console.log(`Verified ${apps.length} installed app(s)`);
if (mode === '--smoke') {
  assert.match(id, /^test\.pippi\.[0-9a-f-]{36}$/i);
  await smoke(loaders);
  console.log((await run(join(parent, 'MacOS/Pip'), ['--test-routing'])).stdout.trim());
}
