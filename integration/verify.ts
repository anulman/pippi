import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execute = promisify(execFile);
const stop = new AbortController();
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => stop.abort());

export function run(file: string, args: string[], timeout = 20_000) {
  return execute(file, args, { timeout, signal: stop.signal, killSignal: 'SIGKILL' });
}

export async function smoke(loaders: string[], timeout = 20_000) {
  const siblings = new AbortController();
  const signal = AbortSignal.any([stop.signal, siblings.signal]);
  const tasks = loaders.map(file => execute(file, ['--smoke'], { signal, timeout, killSignal: 'SIGKILL' }));
  const closed = tasks.map(task => new Promise<void>(resolve => task.child.once('close', () => resolve())));
  try {
    for (const { stdout } of await Promise.all(tasks)) console.log(stdout.trim());
  } finally {
    siblings.abort();
    await Promise.all(closed);
  }
}

export function verifySnapshot(actual: string, expected: string, registry: string, files: string[], parent: string) {
  const apps = JSON.parse(actual);
  assert.ok(Array.isArray(apps));
  assert.deepEqual(apps, JSON.parse(expected));
  const shims = JSON.parse(registry);
  assert.equal(shims.version, 1);
  assert.equal(shims.parentID, parent);
  assert.deepEqual(Object.keys(shims.entries).sort(), apps.map(app => app.id).sort());
  assert.deepEqual(files.filter(f => f.endsWith('.app')).sort(), apps.map(app => `${app.name}.app`).sort());
  for (const app of apps) {
    assert.equal(typeof app.name, 'string');
    assert.match(app.name, /^[A-Za-z][A-Za-z0-9 -]{0,79}$/);
    assert.match(app.id, /^[A-Za-z0-9][A-Za-z0-9.-]{0,255}$/);
    assert.match(app.bundleSuffix, /^[a-z0-9][a-z0-9-]*$/);
    assert.equal(shims.entries[app.id].suffix, app.bundleSuffix);
    assert.ok(shims.entries[app.id].profiles['local:owner']);
  }
  return apps;
}
