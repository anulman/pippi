import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFile, realpath, writeFile } from 'node:fs/promises';
import { writeSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { setTimeout as sleep } from 'node:timers/promises';
import { resolve } from 'node:path';
import { BACKGROUND_CONTEXT as ctx, LocaleChoice, PI_WORKSPACE, WebScripts, Workspace, until, withTicks } from '@earendil-works/pi-roam/v1';
import { owner, testServer } from '@earendil-works/pi-roam/v1/testing';
import { Week, WeekLink } from '../../examples/meal-plan/contract.ts';
import { engineering } from '../../examples/engineering/plugin.ts';
import { MealApp } from '../../examples/meal-plan/plugin.ts';
import { buildEmbedded } from '../../client/embedded/build.mjs';
import { pageAssets } from '../../client/runtime/assets.mjs';
import { contractBinding } from '../../client/runtime/binding.mjs';
import { openSession } from './fixture/session.mjs';

const report = text => writeSync(3, text + '\n');
const children = new Set();
const Relay = engineering.app('app');
const paths = new Map([[MealApp, resolve('view')], [Relay, resolve('relay')]]);
const installation = process.argv[2] ? (await import(process.argv[2])).default : {
  spawn(app, url) {
    return spawn(paths.get(app), [url], { stdio: ['pipe', 'pipe', 'ignore', 'pipe', 'pipe'] });
  },
  async verify({ app, child }) {
    process.kill(child.pid, 0);
    return child.spawnfile === paths.get(app);
  },
};

async function page(reader, write = false) {
  assert.equal(reader.attach, undefined);
  const child = await reader.launch();
  children.add(child);
  child.stdin.on('error', () => child.kill());
  const exit = once(child, 'exit').then(answer => { children.delete(child); return answer; });
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  return {
    exit,
    async click(command) {
      child.stdin.write(command + '\n');
      assert.equal((await lines.next()).value, 'checked');
    },
    async expect(label) {
      const timeout = AbortSignal.timeout(25000);
      for (;;) {
        child.stdin.write(label + '\n');
        const line = (await lines.next()).value;
        if (!line || line === 'closed') throw Error('Lost page');
        const [match, editable] = JSON.parse(line);
        if (match) { assert.equal(editable, write); return; }
        if (timeout.aborted) throw Error('Page timeout');
        await sleep(150);
      }
    },
    async close() {
      child.stdin.end('close\n');
      assert.deepEqual(await exit, [0, null]);
    },
  };
}

let stage = 'bootstrap';
async function check() {
  assert.match(process.env.HOME, /^\/tmp\/pippi-page\.\w+\/home$/);
  await buildEmbedded(process.env.PI_ROAM_ROOT, process.cwd());
  const server = await testServer({ recording: 'recorded', plugins: [resolve('examples/meal-plan'), resolve('examples/engineering')] }, ctx);
  let assets, session;
  try {
    stage = 'client';
    const by = await owner(server, ctx);
    const baseline = server.count('chord.links.open');
    const origin = `http://127.0.0.1:${server.port}`;
    const errors = [];
    session = await openSession({ installation, origin, person: by.person, token: server.token(by), onError: error => errors.push(error) }, ctx);
    stage = 'assets';
    assets = await pageAssets(origin, process.cwd(), [...paths.keys()]);
    stage = 'scopes';
    const language = contractBinding({ type: LocaleChoice, params: {}, read: ['pick'] });
    const scripts = contractBinding({ type: WebScripts, params: {}, read: ['scripts'] });
    let board, locale, week;
    const relay = await session.scope(assets, Relay, async client => {
      locale = await client.get(LocaleChoice, {}, ctx);
      return [language, scripts];
    }, ctx);
    const rootParams = { workspace: PI_WORKSPACE };
    const bindings = allow => [
      language, scripts,
      contractBinding({ type: WeekLink, params: {}, admission: {}, read: ['thing'] }),
      { type: Workspace, params: rootParams, admission: { workspace: week.params.workspace } },
      contractBinding({ ...week, read: ['week', 'name'], allow }),
    ];
    const reader = await session.scope(assets, MealApp, async client => {
      const workspace = (await client.get(Workspace, rootParams, ctx)).info.value.workspace;
      const thing = await until((await client.get(WeekLink, {}, ctx)).thing, Boolean, ctx);
      week = { type: Week.contract, params: { workspace, thing }, admission: { caller: { kind: 'person', person: by.person } } };
      board = withTicks(await client.get(Week.contract, week.params, ctx), 'write');
      await board.create({ shopping: ['SharedFirst'] }, ctx);
      return bindings([]);
    }, ctx);
    const editor = await session.scope(assets, MealApp, () => bindings(['update']), ctx);
    stage = 'views';
    const [first, second, project] = await Promise.all([page(editor, true), page(reader), page(relay)]);
    await project.expect('Project');
    stage = 'live Pi web plugin apply';
    assert.equal(process.cwd(), await realpath(resolve(process.env.HOME, '..')));
    const source = resolve('examples/engineering/web.tsx');
    const baselineSource = await readFile(source, 'utf8');
    assert.ok(baselineSource.includes('Sprint 18'));
    await writeFile(source, baselineSource.replace('Sprint 18', 'UpdatedSprint'));
    await until(server.plugins, state => state.dirty.length > 0, ctx);
    await server.apply(ctx);
    stage = 'render updated Relay';
    await project.expect('UpdatedSprint');
    stage = 'keep Meal Plan after apply';
    await Promise.all([first.expect('SharedFirst'), second.expect('SharedFirst')]);
    report('PASS Pi apply refreshed open Relay in WebKit without dropping either Meal Plan window');
    await project.click('review');
    await project.expect('Diff');
    await Promise.all([first.expect('SharedFirst'), second.expect('SharedFirst')]);
    report('PASS registered Relay project and diff, Meal Plan editor and reader');
    stage = 'shared locale';
    await locale.choose('de', ctx);
    await Promise.all([first, second, project].map(view => view.expect('German')));
    await locale.choose('en', ctx);
    await Promise.all([first, second, project].map(view => view.expect('English')));
    report('PASS both registered apps followed the same upstream locale changes');
    assert.equal(server.count('chord.links.open'), baseline + 1);
    stage = 'page write';
    await first.click('check');
    await until(board.week, value => value.plan.shopping[0].checked, ctx);
    report('PASS editor action persisted, read-only sibling has no enabled controls');
    stage = 'live';
    await board.update({ edits: [{ kind: 'add', item: 'Together' }] }, ctx);
    await Promise.all([first.expect('Together'), second.expect('Together')]);
    await first.close();
    await board.update({ edits: [{ kind: 'add', item: 'Survived' }] }, ctx);
    await second.expect('Survived');
    report('PASS shared live update, independent disposal and survivor update');
    stage = 'host loss';
    const reopened = await page(editor, true);
    await project.expect('Diff');
    await reopened.expect('Survived');
    assert.equal(server.count('chord.links.open'), baseline + 1);
    report('PASS relaunch with exactly one upstream Chord link');
    await editor.close();
    assert.deepEqual(await reopened.exit, [0, null]);
    assert.throws(() => editor.launch(), /Inactive scope/);
    await board.update({ edits: [{ kind: 'add', item: 'ReadOnly' }] }, ctx);
    await second.expect('ReadOnly');
    report('PASS editor scope withdrawn independently');
    await project.expect('Diff');
    stage = 'installation revocation';
    const other = await page(reader);
    await other.expect('ReadOnly');
    await session.revoke(MealApp);
    assert.deepEqual(await second.exit, [0, null]);
    assert.deepEqual(await other.exit, [0, null]);
    assert.throws(() => reader.launch(), /Inactive scope/);
    await assert.rejects(session.scope(assets, MealApp, assert.fail, ctx), /Installation revoked/);
    await project.expect('Diff');
    await locale.choose('de', ctx);
    await project.expect('German');
    assert.equal(server.count('chord.links.open'), baseline + 1);
    report('PASS installation revocation closed both Meal Plan windows; Relay stayed live on the same link');
    stage = 'upstream loss';
    await server.stop(ctx);
    assert.deepEqual(await project.exit, [0, null]);
    assert.deepEqual(errors, []);
    report('PASS unexpected upstream loss closed Relay');
  } finally {
    for (const child of children) child.kill();
    assets?.close();
    await session?.close();
    await server.close(ctx);
  }
}
check().catch(() => { report(`FAIL ${stage}`); process.exitCode = 1; });
