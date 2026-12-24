import manifest from '../../plugins/pippi/plugin.json' with { type: 'json' };
import { execFileSync } from 'node:child_process';
import { existsSync, rmSync, writeFileSync, writeSync } from 'node:fs';
import { request } from 'node:http';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { BACKGROUND_CONTEXT, ThingsList, until, withAbortSignal, withTicks } from '@earendil-works/pi-roam/v1';
import { ControlPlugins } from '@earendil-works/pi-roam/v1/control';
import { PublicAddressKind } from '@earendil-works/pi-roam/v1/public-address';
import { Things } from '@earendil-works/pi-roam/v1/server';
import { MySignIns } from '@earendil-works/pi-roam/v1/sign-in';
import { owner, person, testServer } from '@earendil-works/pi-roam/v1/testing';

const report = line => writeSync(3, `${line}\n`);
const deadline = () => withAbortSignal(AbortSignal.timeout(30000), BACKGROUND_CONTEXT);
const linkPath = '/_pi-roam/sign-in/link/';
const tailnet = /^https:\/\/(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.){2}ts\.net:18443$/;
let stage = 'usage: tools/remote/check.sh [--serve] [--origin https://machine.tailnet.ts.net:18443]';

function probe(port, origin, path, token) {
  return new Promise((resolve, reject) => {
    const req = request({
      hostname: '127.0.0.1', port, path, method: token ? 'POST' : 'GET',
      headers: { Host: origin.host, Origin: origin.origin, 'Content-Type': 'application/json' },
      signal: deadline().abortSignal,
    }, response => {
      response.resume();
      response.on('error', reject);
      response.on('end', () => {
        if (response.statusCode === 200) return resolve();
        stage += ` (HTTP ${response.statusCode})`;
        reject();
      });
    });
    req.on('error', error => {
      if (error.name === 'AbortError') stage += ' (timeout)';
      reject();
    });
    req.end(token && JSON.stringify({ token }));
  });
}

async function rows(source, ctx) {
  const watch = await source.watch(ctx);
  const list = watch.value.rows;
  await watch.stop();
  return list;
}

async function check(server, { origin, serve }, stop) {
  const { port } = server;
  const local = new URL(`http://127.0.0.1:${port}`);
  const target = origin ? new URL(origin) : local;
  stage = 'loopback listener';
  const sockets = execFileSync('/usr/sbin/lsof', ['-anP', '-p', String(process.pid), '-iTCP', '-sTCP:LISTEN', '-Fn'],
    { encoding: 'utf8', timeout: 5000 });
  if (sockets.split('\n').filter(s => s.startsWith('n')).join() !== `n${local.host}`) throw Error();
  stage = 'loopback page';
  await probe(port, local, '/');
  report(`PASS: loopback ${local.origin}`);

  stage = 'Pi plugin registry';
  const context = deadline();
  const workspace = await server.host.root(async ctx => (await ctx.get(Things, {})).pi({}, ctx), context);
  const admin = await server.client(await owner(server, context), context);
  await admin.root(async ctx => {
    const control = await ctx.get(ControlPlugins, {});
    const plugins = await rows(control.plugins, ctx);
    if (!plugins.some(p => p.manifest?.name === manifest.name && p.state.kind === 'loaded')) throw Error();
    report(`PASS: Pi registered ${manifest.name}`);
    if (!origin) return;
    stage = 'Public address';
    const list = await ctx.get(ThingsList, { workspace, kind: PublicAddressKind.name, from: '' });
    const [address] = await rows(list.list, ctx);
    const ref = await ctx.get(PublicAddressKind.contract, { workspace, thing: address.thing });
    const hosts = await withTicks(ref, 'edit').change({ add: [target.host] }, ctx);
    if (hosts.length !== 1 || hosts[0] !== target.host) throw Error();
  }, context);
  stage = 'sign-in page admission';
  await probe(port, target, linkPath);
  report('PASS: sign-in page admitted the configured Host and Origin over loopback');

  stage = 'disposable Viewer';
  const viewer = await person(server, { name: 'Remote test', in: [workspace], role: 'viewer' }, context);
  const client = await server.client(viewer, context);
  const file = resolve(server.dataDir, 'start.url');
  await client.root(async ctx => {
    const mine = await ctx.get(MySignIns, {});
    async function deviceLink() {
      const { url } = await mine.linkDevice({ origin: local.origin }, ctx);
      const link = new URL(url);
      if (link.origin !== target.origin || link.pathname !== linkPath || !link.hash || link.search) throw Error();
      return link;
    }
    stage = 'device sign-in';
    const link = await deviceLink();
    await probe(port, target, linkPath, link.hash.slice(1));
    const signIns = await rows(mine.list, ctx);
    if (signIns.length !== 1 || signIns[0].provider !== 'link') throw Error();
    if (!await mine.revoke({ signIn: signIns[0].signIn }, ctx)) throw Error();
    await until(mine.list, list => !list.rows.length, ctx);
    report('PASS: disposable Viewer signed in by device link and signed out');
    if (!serve) return;
    stage = 'private handoff';
    writeFileSync(file, (await deviceLink()).href, { mode: 0o600, flag: 'wx' });
    report(`READY: private device link in ${file}`);
  }, context);
  if (!serve) return;
  const timer = setTimeout(stop.resolve, 9 * 60_000);
  try {
    await client.root(async ctx => {
      const mine = await ctx.get(MySignIns, {});
      const signedIn = until(mine.list, list => list.rows.some(row => row.provider === 'link'), ctx);
      if (await Promise.race([signedIn, stop.promise])) {
        rmSync(file, { force: true });
        report('PASS: Pi accepted the Viewer handoff');
        await stop.promise;
      }
    }, BACKGROUND_CONTEXT);
  } finally {
    clearTimeout(timer);
  }
}

async function run() {
  if (process.env.HOME !== process.env.TMPDIR || !process.env.HOME?.startsWith(resolve('tools/remote/dist/pi.'))) {
    throw Error();
  }
  const { values } = parseArgs({ options: { serve: { type: 'boolean' }, origin: { type: 'string' } } });
  if (values.origin !== undefined && !tailnet.test(values.origin)) throw Error();
  const stop = Promise.withResolvers();
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => stop.resolve());
  stage = 'disposable Pi startup';
  const server = await testServer({ plugins: [resolve('plugins/pippi')] }, deadline());
  try {
    await check(server, values, stop);
    stage = 'disposable Pi cleanup';
  } finally {
    await server.close(deadline());
  }
  if (server.errors.length || server.pageErrors.length || existsSync(server.dataDir)) throw Error();
}

run().catch(() => {
  report(`FAIL: ${stage}`);
  process.exitCode = 1;
});
