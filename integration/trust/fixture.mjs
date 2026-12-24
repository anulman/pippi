import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { copyFileSync, cpSync, mkdirSync, readFileSync, renameSync, writeFileSync, writeSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { installedPages } from './installation.mjs';

const here = import.meta.dirname;
const host = readFileSync(join(here, 'host'), 'utf8').trim();
const profile = randomUUID();
const helper = join(here, 'admit');
const report = text => writeSync(3, text + '\n');
const meal = 'meal.plan.app';
const relay = 'demo.engineering.app';
const page = app => `http://127.0.0.1/?app=${app}`;

function prepareHost() {
  const bundle = join(here, 'Host.app');
  const contents = join(bundle, 'Contents');
  const loader = join(contents, 'Helpers/PippiLoader');
  mkdirSync(join(contents, 'MacOS'), { recursive: true });
  mkdirSync(join(contents, 'Helpers'));
  copyFileSync(helper, join(contents, 'MacOS/Host'));
  copyFileSync(resolve('view'), loader);
  const plist = join(contents, 'Info.plist');
  writeFileSync(plist, JSON.stringify({ CFBundleIdentifier: host, CFBundleExecutable: 'Host', CFBundlePackageType: 'APPL' }));
  execFileSync('/usr/bin/plutil', ['-convert', 'xml1', plist]);
  for (const path of [loader, bundle]) execFileSync('/usr/bin/codesign', ['--force', '--sign', '-', path], { stdio: 'pipe' });
}

function install(app) {
  const receipt = join(here, `${app}.receipt`);
  const { bundle, ...pin } = JSON.parse(execFileSync(helper, ['issue', app, profile, here, receipt]));
  assert.equal(pin.installation.app, app);
  assert.equal(pin.installation.profile, profile);
  return { pin, bundle, receipt };
}

async function rejected(record, url = page(meal)) {
  const gate = installedPages(helper, [record]);
  const child = gate.spawn(meal, url);
  const result = once(child, 'close', { signal: AbortSignal.timeout(5000) });
  const replies = [];
  child.stdio[4].on('data', bytes => replies.push(bytes));
  try {
    assert.deepEqual(await result, [1, null]);
    assert.equal(replies.length, 0);
  } finally { child.kill(); }
}

const registry = join(here, 'installations.json');
if (process.argv[2] === '--install') {
  prepareHost();
  writeFileSync(registry, JSON.stringify([install(meal), install(relay)]), { flag: 'wx', mode: 0o600 });
  process.exit(0);
}
const [a, b] = JSON.parse(readFileSync(registry));
assert.equal(a.pin.issuer, b.pin.issuer);
const clone = join(here, 'Copy.app');
cpSync(a.bundle, clone, { recursive: true });
await rejected({ ...a, bundle: clone });
const loader = bundle => join(bundle, 'Contents/MacOS/PippiLoader');
const original = join(here, 'original');
renameSync(loader(a.bundle), original);
try {
  copyFileSync(loader(b.bundle), loader(a.bundle));
  await rejected(a);
} finally { renameSync(original, loader(a.bundle)); }
report('PASS live executable substitution refused in the original bundle');
await rejected({ ...a, receipt: b.receipt });
await rejected(a, page(relay));
for (const field of ['profile', 'generation']) {
  const pin = structuredClone(a.pin);
  pin.installation[field] = randomUUID();
  await rejected({ ...a, pin });
}
const receipt = join(here, 'altered.receipt');
const altered = JSON.parse(readFileSync(a.receipt));
const bytes = Buffer.from(altered.signature, 'base64');
bytes[0] ^= 1;
altered.signature = bytes.toString('base64');
writeFileSync(receipt, JSON.stringify(altered));
await rejected({ ...a, receipt });
report('PASS copied bundle, swapped receipt, wrong app, profile, generation and altered signature refused');
const installation = installedPages(helper, [a, b]);
if (process.argv[2] === '--native') {
  for (const app of [meal, relay]) {
    const child = installation.spawn(app, page(app));
    const exit = once(child, 'exit', { signal: AbortSignal.timeout(5000) });
    assert.ok(await installation.verify({ app, child }));
    assert.equal(await installation.verify({ app, child }), false);
    const result = once(child.stdio[3], 'data', { signal: AbortSignal.timeout(3000) });
    child.stdio[3].write('A');
    assert.equal(String((await result)[0]), 'A');
    installation.revoke(app);
    assert.throws(() => installation.spawn(app, page(app)), /not installed/);
    assert.deepEqual(await exit, [0, null]);
  }
  report('PASS both signed executables admitted, each endpoint used once and revoked independently');
}
export default installation;
