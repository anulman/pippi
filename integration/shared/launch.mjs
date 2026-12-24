import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { launchPage } from './fixture/launch.mjs';

const app = 'test.example';
const url = `http://127.0.0.1:12345/?app=${app}`;
let child, exit;
function start(id, address) {
  assert.equal(id, app);
  assert.equal(address, url);
  child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {
    stdio: ['pipe', 'pipe', 'ignore', 'pipe', 'pipe'],
  });
  exit = once(child, 'exit');
  return child;
}
for (const answer of [false, undefined, 'approved', true]) {
  const proof = Promise.withResolvers();
  const started = Promise.withResolvers();
  let attached = 0;
  const pending = launchPage({ spawn: start, verify(input) {
    assert.equal(input.child, child);
    assert.equal(input.app, app);
    started.resolve();
    return proof.promise;
  } }, app, url, pipe => {
    assert.equal(pipe, child.stdio[3]);
    attached++;
  });
  await started.promise;
  assert.equal(attached, 0);
  proof.resolve(answer);
  if (answer === true) {
    assert.equal(await pending, child);
    assert.equal(attached, 1);
    child.kill('SIGKILL');
  } else {
    await assert.rejects(pending, /Installation denied/);
    assert.equal(attached, 0);
  }
  assert.deepEqual(await exit, [null, 'SIGKILL']);
}
await assert.rejects(launchPage({
  spawn: start,
  verify() { throw Error('Proof failed'); },
}, app, url, () => assert.fail('Unexpected attachment')), /Proof failed/);
assert.deepEqual(await exit, [null, 'SIGKILL']);
await assert.rejects(launchPage({
  spawn: start,
  verify({ child }) {
    child.kill('SIGKILL');
    return new Promise(() => {});
  },
}, app, url, () => assert.fail('Unexpected attachment')), /Installation denied/);
await exit;
console.log('PASS only affirmative process proof attaches the spawned socket');
