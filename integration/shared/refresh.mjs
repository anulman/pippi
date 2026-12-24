import assert from 'node:assert/strict';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  BACKGROUND_CONTEXT as ctx, createHost, memoryLinkPair, until, WebScripts, withAbortSignal,
} from '@earendil-works/pi-roam/v1';
import { owner, testServer } from '@earendil-works/pi-roam/v1/testing';
import { pageAssets } from '../../client/runtime/assets.mjs';
import { contractBinding } from '../../client/runtime/binding.mjs';
import { createReaderHost } from '../../client/runtime/host.mjs';

const home = await mkdtemp(join(tmpdir(), 'pippi-refresh-'));
const root = join(home, 'engineering');
const app = 'demo.engineering.app';
const errors = [];
const onError = error => errors.push(error);
const views = [];
let server, reader, assets;
const deadline = () => withAbortSignal(AbortSignal.timeout(15000), ctx);
async function open() {
  const [local, remote] = memoryLinkPair();
  reader.accept(local);
  const view = createHost({ onError });
  views.push(view);
  view.connect(remote, { principal: { kind: 'server' } }, ctx);
  await view.load([], ctx);
  return (await view.get(WebScripts, {}, deadline())).scripts;
}
async function bootstrap() {
  const page = await fetch(assets.url(app));
  assert.equal(page.status, 200);
  assert.equal(page.headers.get('referrer-policy'), 'no-referrer');
  const policy = page.headers.get('content-security-policy');
  assert.ok(policy.includes("img-src 'self' data: blob: https://covers.example.org/books/;"));
  assert.ok(policy.includes("connect-src 'none';"));
  return (await page.text()).match(/<script defer src="([^"]+\.js)"/)[1];
}
try {
  await cp('examples/engineering', root, { recursive: true });
  await writeFile(join(root, 'server.ts'), `
    import { contribute, defineFacet } from '@earendil-works/pi-roam/v1';
    import { Http } from '@earendil-works/pi-roam/v1/server';
    import { engineering } from './plugin.ts';
    export default defineFacet(host => {
      contribute(host, engineering.id('covers'), self => self.contribute(Http, { csp: {
        'img-src': ['https://covers.example.org/books/', 'https:', 'http://plain.example.org', 'https://*.example.org'],
      } }));
    });
  `);
  server = await testServer({ recording: 'recorded', plugins: [root] }, ctx);
  const by = await owner(server, ctx);
  const baseline = server.count('chord.links.open');
  const client = await server.client(by, ctx);
  assets = await pageAssets(`http://127.0.0.1:${server.port}`, process.cwd(), [app]);
  const before = await bootstrap();
  const bindings = [contractBinding({ type: WebScripts, params: {}, read: ['scripts'] })];
  reader = await createReaderHost({ client, bindings, onError }, deadline());
  const scripts = await Promise.all([open(), open()]);
  for (const state of scripts) assert.equal(state.value.set.combined, before);

  const file = join(root, 'web.tsx');
  await writeFile(file, (await readFile(file, 'utf8')).replace('Sprint 18', 'Sprint 19'));
  await until(server.plugins, state => state.dirty.length > 0, deadline());
  await server.apply(ctx);
  const changes = await Promise.all(scripts.map(state => until(state,
    value => value.kind === 'built' && value.set.combined !== before, deadline())));
  const after = await bootstrap();
  for (const { set } of changes) {
    assert.equal(after, set.combined);
    const changed = set.plugins.find(entry => entry.name === 'engineering');
    const response = await fetch(new URL(changed.url, assets.url(app)));
    assert.ok((await response.text()).includes('Sprint 19'));
  }
  assert.equal(server.count('chord.links.open'), baseline + 1);
  assert.deepEqual(errors, []);
  assert.deepEqual(server.errors, []);
  console.log('PASS two readers follow Pi apply and relaunch on one upstream link');
} finally {
  for (const view of views) await view.close(ctx);
  await reader?.close();
  assets?.close();
  await server?.close(ctx);
  await rm(home, { recursive: true, force: true });
}
