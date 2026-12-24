import assert from 'node:assert/strict';
import { once } from 'node:events';
import { Duplex } from 'node:stream';
import { openSession } from './integration/shared/fixture/session.mjs';
import { spawnSync } from 'node:child_process';
import { createHash, createPublicKey, randomBytes, verify } from 'node:crypto';
import { existsSync, writeSync } from 'node:fs';
import { BACKGROUND_CONTEXT, Me, withAbortSignal } from '@earendil-works/pi-roam/v1';
import { SignInFlow, SignIns } from '@earendil-works/pi-roam/v1/server/sign-in';
import { owner, testServer } from '@earendil-works/pi-roam/v1/testing';

const report = text => writeSync(3, `${text}\n`);
const deadline = () => withAbortSignal(AbortSignal.timeout(30000), BACKGROUND_CONTEXT);
const device = (action, nonce) => spawnSync('./device', [action], {
  env: { HOME: process.env.NATIVE_HOME, PATH: process.env.PATH, TMPDIR: process.env.TMPDIR },  input: nonce && nonce.toString('base64') + '\n', encoding: 'utf8', timeout: 15000,
});

function launch() {
  const nonce = randomBytes(32);
  const child = device('prove', nonce);
  if (child.status !== 0) report(`native exit ${child.status} ${child.signal} ${child.stderr.match(/TEST device: .+/)?.[0] || ''}`);
  assert.equal(child.status, 0);
  const [der, signature] = child.stdout.trim().split(' ').map(value => Buffer.from(value, 'base64'));
  const key = createPublicKey({ format: 'der', type: 'spki', key: der });
  assert.equal(key.asymmetricKeyDetails.namedCurve, 'prime256v1');
  const message = Buffer.concat([Buffer.from('Pippi TEST SignInFlow v1\0'), nonce]);
  assert.ok(verify('sha256', message, key, signature));
  return { provider: 'test-device', subject: createHash('sha256').update(der).digest('hex') };
}

let stage = 'key relaunch';
try {
  assert.match(process.env.HOME, /^\/tmp\/pippi-protected\.\w+\/home$/);
  assert.equal(process.env.HOME, process.env.TMPDIR);
  const identity = launch();
  assert.deepEqual(launch(), identity);
  report('PASS independent native launches signed fresh challenges with one public key');
  stage = 'disposable server';
  const server = await testServer({ recording: 'recorded' }, deadline());
  let session;
  try {
    const person = (await owner(server, deadline())).person;
    await server.host.root(async ctx => {
      const flow = await ctx.get(SignInFlow, {});
      const signs = await ctx.get(SignIns, {});
      const disabled = new Set();
      async function authenticate() {
        const proof = launch();
        assert.deepEqual(proof, identity);
        if (disabled.has(proof.subject)) return { kind: 'disabled' };
        return flow.complete({ ...proof, name: 'Fixture', label: 'Pippi TEST', makes: 'none', kind: 'device' }, ctx);
      }
      stage = 'enrollment';
      assert.equal((await authenticate()).kind, 'refused');
      await flow.identify({ ...identity, person }, ctx);
      stage = 'Pi sign-in';
      const signed = [await authenticate(), await authenticate()];
      for (const result of signed) {
        assert.equal(result.kind, 'signed-in');
        assert.equal((await signs.verify(result.issued.token, ctx)).person, person);
      }
      assert.notEqual(signed[0].issued.signIn, signed[1].issued.signIn);
      report('PASS Pi refused before enrollment, then verified distinct sign-ins for the same person');
      stage = 'Host session';
      const origin = `http://127.0.0.1:${server.port}`;
      const baseline = server.count('chord.links.open');
      const errors = [];
      session = await openSession({ origin, person, token: signed[0].issued.token, onError: error => errors.push(error) }, deadline());
      const scope = await session.scope({ url: () => origin }, 'fixture', () => [{ type: Me, params: {} }], deadline());
      const pipes = [0, 1].map(() => new Duplex({ read() {}, write(_bytes, _encoding, done) { done(); } }));
      for (const pipe of pipes) scope.attach(pipe);
      assert.equal(server.count('chord.links.open'), baseline + 1);
      assert.ok(pipes.every(pipe => !pipe.destroyed));
      const closed = Promise.all(pipes.map(pipe => once(pipe, 'close', { signal: AbortSignal.timeout(10000) })));
      stage = 'revocation';
      disabled.add(identity.subject);
      await flow.revokeIdentity(identity, ctx);
      await closed;
      assert.throws(() => scope.attach(null), /Inactive scope/);
      assert.deepEqual(errors, []);
      report('PASS revocation closed both attached Host pipes on one upstream connection');
      for (const result of signed) assert.equal(await signs.verify(result.issued.token, ctx), null);
      assert.equal((await authenticate()).kind, 'disabled');
      report('PASS Pi revoked both sign-ins; fixture provider refused a subsequent valid proof');
    }, deadline());
  } finally {
    await session?.close();
    await server.close(deadline());
  }
  assert.equal(server.errors.length, 0);
  assert.ok(!existsSync(server.dataDir));
  stage = 'local removal';
  assert.equal(device('remove').status, 0);
  assert.equal(device('absent').status, 0);
  assert.equal(device('prove', randomBytes(32)).status, 3);
  report('PASS separate process confirmed removal and could not sign again');
} catch (error) {
  report(`FAIL ${stage}: ${error.name} ${error.code || ''} ${error.stack?.match(/probe.mjs:(\d+)/)?.[1] || ''}`);
  process.exitCode = 1;
}
