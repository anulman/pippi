import assert from 'node:assert/strict';
import manifest from '../../plugins/pippi/plugin.json' with { type: 'json' };
import { copyFileSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { isAbsolute, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  BACKGROUND_CONTEXT, idOf, PI_WORKSPACE, sessionOf, ThingsList, until, uuidv7, withAbortSignal, withTicks, Workspace,
} from '@earendil-works/pi-roam/v1';
import { makeThing, makeWorkspace, Things } from '@earendil-works/pi-roam/v1/server';
import { AgentConversation, ROOT_MAIN, SessionWorkspace } from '@earendil-works/pi-roam/v1/sessions';
import { owner, TEST_MODEL_PROVIDER, testServer } from '@earendil-works/pi-roam/v1/testing';

const prompts = [
  'Make a meal plan with bean tacos on Tuesday. Add beans and limes to the shopping list.',
  'Change Tuesday to lentil curry and add lentils to the shopping list.',
];
const deadline = () => withAbortSignal(AbortSignal.timeout(30_000), BACKGROUND_CONTEXT);
let stage = 'fresh private server directory';

async function prepare(dir) {
  assert.ok(isAbsolute(dir) && isAbsolute(process.env.HOME) && isAbsolute(process.env.TMPDIR));
  const info = lstatSync(dir);
  assert.ok(info.isDirectory() && info.uid === process.getuid() && (info.mode & 0o777) === 0o700);
  assert.deepEqual(readdirSync(dir), ['plugins']);
  const plugins = join(dir, 'plugins');
  assert.ok(lstatSync(plugins).isDirectory());
  assert.deepEqual(readdirSync(plugins).sort(), [manifest.name, 'meal-plan'].sort());
  for (const name of readdirSync(plugins)) assert.ok(lstatSync(join(plugins, name)).isDirectory());

  stage = 'scripted provider';
  const demo = join(plugins, 'demo-model');
  mkdirSync(demo, { mode: 0o700 });
  const manifest = { name: 'pip.demo-model', version: '0.1.0', title: 'Scripted demo',
    description: 'Offline Meal Plan recording with two scripted requests.', requires: ['pi.harness', 'pi.providers'] };
  writeFileSync(join(demo, 'plugin.json'), JSON.stringify(manifest));
  for (const file of ['contract.ts', 'server.ts']) {
    const source = readFileSync(join(TEST_MODEL_PROVIDER, file), 'utf8');
    writeFileSync(join(demo, file), source.replaceAll('pi.test-model-provider', 'pip.demo-model'), { flag: 'wx' });
  }
  copyFileSync(new URL('./worker.ts', import.meta.url), join(demo, 'worker.ts'));

  const hook = registerHooks({
    resolve(specifier, context, next) {
      if (specifier.startsWith('@earendil-works/pi-roam/')) return next(specifier, { ...context, parentURL: import.meta.url });
      return next(specifier, context);
    },
  });
  try {
    const { FauxModelProvider } = await import(pathToFileURL(join(demo, 'contract.ts')));
    const { Week } = await import(pathToFileURL(join(plugins, 'meal-plan', 'contract.ts')));
    return { FauxModelProvider, Week };
  } finally {
    hook.deregister();
  }
}

async function seed(server, { FauxModelProvider, Week }) {
  stage = 'machine owner';
  const ctx = deadline();
  const principal = await owner(server, ctx);
  const client = await server.client(principal, ctx);
  const pi = await client.get(Workspace, { workspace: PI_WORKSPACE }, ctx);
  const workspace = pi.info.value.workspace;
  const by = { kind: 'person', person: principal.person };
  stage = 'Meal Plan session';
  const made = await server.host.root(async call => {
    const things = await call.get(Things, {});
    const { thing: provider } = await makeThing(things, FauxModelProvider, {
      workspace, by, name: 'Scripted demo', input: { script: prompts },
    }, call);
    const model = { provider, model: 'faux-1', thinking: 'off' };
    return makeWorkspace(things, SessionWorkspace, {
      workspace, by, name: 'Meal Plan', input: { model, location: null },
    }, call);
  }, ctx);
  const session = sessionOf(made.workspace);
  stage = 'Meal Plan permission';
  const weeks = await client.get(ThingsList, { workspace, kind: Week.name, from: 'here' }, ctx);
  const { rows } = await until(weeks.list, list => list.rows.length > 0, ctx);
  assert.equal(rows.length, 1);
  const thing = idOf(Week, rows[0]);
  const board = withTicks(await client.get(Week.contract, { workspace, thing }, ctx), 'read');
  assert.equal(board.week.value.plan, null);
  await pi.setRole({ party: { kind: 'agent', session }, thing, role: 'editor' }, ctx);
  return { session, workspace, thing, person: principal.person };
}

async function selfCheck(dataDir, { session, workspace, thing, person }, Week) {
  stage = 'test drive instructions';
  const guide = readFileSync(new URL('./Start Here.txt', import.meta.url), 'utf8');
  for (const prompt of prompts) assert.ok(guide.split('\n').includes(prompt));
  stage = 'reopen seeded data';
  const server = await testServer({ dataDir }, deadline());
  try {
    const ctx = deadline();
    const principal = await owner(server, ctx);
    assert.equal(principal.person, person);
    const client = await server.client(principal, ctx);
    const board = withTicks(await client.get(Week.contract, { workspace, thing }, ctx), 'read');
    assert.equal(board.week.value.plan, null);
    const feed = withTicks(await client.get(AgentConversation, { session, conversation: ROOT_MAIN }, ctx), 'send');
    assert.equal(feed.view.value.entries.length, 0);
    async function ask(prompt, expected) {
      const ctx = deadline();
      const count = feed.view.value.entries.length;
      await feed.submit({ parts: [prompt], whenBusy: 'followUp', requestId: uuidv7() }, ctx);
      const view = await until(feed.view, value => value?.entries.slice(count).some(entry =>
        entry.kind === 'pi.assistant' && entry.model[0].content.some(part => part.text?.startsWith('**Scripted demo**'))), ctx);
      const entries = view.entries.slice(count);
      const answer = entries.findLast(entry => entry.kind === 'pi.assistant');
      assert.ok(answer.model[0].content.some(part => part.text?.includes(expected)));
      return entries.filter(entry => entry.kind === 'pi.tool-result').map(entry => {
        const result = entry.model[0];
        assert.equal(result.isError, false);
        assert.equal(result.toolName, 'codemode');
        assert.equal(result.details.calls.length, 1);
        assert.equal(result.details.calls[0].status, 'ok');
        return result.details.calls[0];
      });
    }
    stage = 'create and propose';
    const calls = await ask(prompts[0], 'Install on this Mac');
    assert.deepEqual(calls.map(call => call.name), ['meal__plan__week__create', 'pippi__host__tools__propose']);
    assert.deepEqual(calls[1].subject, { app: 'meal.plan.app' });
    assert.deepEqual(board.week.value.plan, {
      menu: [{ day: 'Tuesday', dinner: 'Bean tacos' }],
      shopping: [{ item: 'Beans', checked: false }, { item: 'Limes', checked: false }],
    });
    stage = 'live edit';
    const edits = await ask(prompts[1], 'Tuesday is now **Lentil curry**');
    assert.deepEqual(edits.map(call => call.name), ['meal__plan__week__update']);
    assert.deepEqual(board.week.value.plan.menu, [{ day: 'Tuesday', dinner: 'Lentil curry' }]);
    assert.deepEqual(board.week.value.plan.shopping.map(row => row.item), ['Beans', 'Limes', 'Lentils']);
    stage = 'unscripted request';
    assert.deepEqual(await ask(`Do not do this: ${prompts[0]}`, 'Try these requests'), []);
  } finally {
    await server.stop(deadline());
  }
  assert.equal(server.errors.length, 0);
}

async function run() {
  process.umask(0o077);
  const dir = process.argv[2];
  const check = process.argv[3] === '--self-check';
  assert.equal(process.argv.length, check ? 4 : 3);
  const contracts = await prepare(dir);
  const dataDir = realpathSync(dir);
  stage = 'disposable Pi startup';
  const server = await testServer({ dataDir }, deadline());
  let seeded;
  try {
    seeded = await seed(server, contracts);
  } finally {
    await server.stop(deadline());
  }
  assert.equal(server.errors.length, 0);
  if (check) await selfCheck(dataDir, seeded, contracts.Week);
  console.log(check ? 'PASS: scripted demo' : 'READY: empty Meal Plan chat with scripted demo model');
}

run().catch(() => {
  console.error(`FAIL: ${stage}`);
  process.exitCode = 1;
});
