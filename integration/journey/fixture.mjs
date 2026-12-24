import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, readdirSync, renameSync, rmSync, writeFileSync, writeSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import {
  BACKGROUND_CONTEXT, idOf, PI_WORKSPACE, ThingsList, until, uuidv7, withAbortSignal, withTicks, Workspace,
} from '@earendil-works/pi-roam/v1';
import { AgentConversation, ROOT_MAIN, SessionDefaultsKind } from '@earendil-works/pi-roam/v1/sessions';
import { MySignIns } from '@earendil-works/pi-roam/v1/sign-in';
import { callAnswer, owner, TEST_MODEL_PROVIDER, testModelProvider, testServer } from '@earendil-works/pi-roam/v1/testing';

const report = line => writeSync(3, `${line}\n`);
const deadline = () => withAbortSignal(AbortSignal.timeout(30_000), BACKGROUND_CONTEXT);
const selfCheck = process.argv[2] === '--self-check';
const dir = selfCheck ? process.env.HOME : process.argv[2];
const file = name => join(dir, name);
const privateFile = { flag: 'wx', mode: 0o600 };
const app = 'meal.plan.app';
const create = {
  prompt: 'Make a meal plan with bean tacos on Tuesday. Add beans and limes to the shopping list.',
  code: `await tools.meal__plan__week__create({menu: [{day: 'Tuesday', dinner: 'Bean tacos'}], shopping: ['Beans', 'Limes']});
    return await tools.pippi__host__tools__propose({app: '${app}'})`,
  tools: ['meal__plan__week__create', 'pippi__host__tools__propose'],
  answer: 'Synthetic test model: I created the plan. You decide whether to install Meal Plan here.',
};
const custom = {
  prompt: 'Build a small counter app.',
  code: `const {widget} = await tools.pi__html_widgets__widget__make({name:'Counter',html:'<button>Count</button>'});
    await tools.pi__things__workspace__open({thing: widget});
    return await tools.pippi__host__tools__widget({widget, icon:'<svg viewBox="0 0 64 64"><circle cx="32" cy="32" r="24" fill="#b64583"/></svg>'})`,
  tools: ['pi__html_widgets__widget__make', 'pi__things__workspace__open', 'pippi__host__tools__widget'],
  answer: 'Synthetic test model: I suggested the new counter.',
};
const update = {
  prompt: 'Change Tuesday to lentil curry and add lentils to the shopping list.',
  code: `return await tools.meal__plan__week__update({edits: [
    {kind: 'meal', day: 'Tuesday', previous: 'Bean tacos', dinner: 'Lentil curry'},
    {kind: 'add', item: 'Lentils'}
  ]})`,
  tools: ['meal__plan__week__update'],
  answer: 'Synthetic test model: Tuesday is now lentil curry. I added lentils to the shopping list.',
};
let stage = 'private temporary directory';
let stopped = false;
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => { stopped = true; });

async function makeSession(server, by, workspace, ctx) {
  const script = [create, custom, update].flatMap(({ code, answer }) => [callAnswer('codemode', { code }), answer]);
  const provider = await testModelProvider(server, { workspace, by, name: 'Synthetic test model', script }, ctx);
  const model = { provider, model: 'faux-1', thinking: 'off' };
  const client = await server.client(by, ctx);
  const defaults = await client.get(ThingsList, { workspace, kind: SessionDefaultsKind.name, from: 'here' }, ctx);
  const { rows } = await until(defaults.list, value => value.rows.length > 0, ctx);
  const thing = idOf(SessionDefaultsKind, rows[0]);
  const edit = withTicks(await client.get(SessionDefaultsKind.contract, { workspace, thing }, ctx), 'edit');
  await edit.setFields({ model, location: null }, ctx);
  const { Chat } = await import(pathToFileURL(join(process.env.PIP_PLUGIN_ROOT, 'chat.ts')));
  const chats = await client.get(Chat, { app: '' }, ctx);
  return (await chats.create({}, ctx)).id;
}

async function ask(feed, { prompt, tools, answer }) {
  stage = tools.join(', ');
  const ctx = deadline();
  await feed.submit({ parts: [prompt], whenBusy: 'followUp', requestId: uuidv7() }, ctx);
  const view = await until(feed.view, value => value?.entries.some(entry =>
    entry.kind === 'pi.assistant' && entry.model[0].content.some(part => part.text === answer)), ctx);
  const result = view.entries.findLast(entry => entry.kind === 'pi.tool-result').model[0];
  assert.equal(result.toolName, 'codemode');
  assert.equal(result.isError, false);
  const calls = result.details.calls;
  assert.deepEqual(calls.map(call => call.name), tools);
  for (const call of calls) assert.equal(call.status, 'ok');
  report(`PASS: synthetic test model called ${stage} in one turn`);
  return calls.at(-1).subject;
}

async function signIn(client, base, session, widget) {
  stage = 'test profile sign-in';
  const ctx = deadline();
  const mine = await client.get(MySignIns, {}, ctx);
  const link = new URL((await mine.linkDevice({ origin: base }, ctx)).url);
  assert.equal(link.origin, base);
  assert.equal(link.pathname, '/_pi-roam/sign-in/link/');
  assert.ok(link.hash && !link.search);
  if (selfCheck) {
    const response = await fetch(base + link.pathname, {
      method: 'POST', headers: { Origin: base, 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: link.hash.slice(1) }), redirect: 'error', signal: AbortSignal.timeout(5000),
    });
    assert.equal(response.status, 200);
    await until(mine.list, list => list.rows.some(row => row.provider === 'link'), ctx);
    report('PASS: disposable sign-in');
    return;
  }
  writeFileSync(file('start.url'), link.href, privateFile);
  writeFileSync(file('ready.tmp'), JSON.stringify({ base, session, widget }), privateFile);
  renameSync(file('ready.tmp'), file('ready.json'));
  report('READY: private sign-in and session files');
}

async function journey(server, Week) {
  stage = 'loopback listener';
  const base = `http://127.0.0.1:${server.port}`;
  const sockets = execFileSync('/usr/sbin/lsof', ['-anP', '-p', String(process.pid), '-iTCP', '-sTCP:LISTEN', '-Fn'],
    { encoding: 'utf8', timeout: 5000 });
  assert.deepEqual(sockets.split('\n').filter(line => line.startsWith('n')), [`n127.0.0.1:${server.port}`]);
  stage = 'Coding session and Meal Plan permission';
  const ctx = deadline();
  const by = await owner(server, ctx);
  const client = await server.client(by, ctx);
  const pi = await client.get(Workspace, { workspace: PI_WORKSPACE }, ctx);
  const workspace = pi.info.value.workspace;
  const session = await makeSession(server, by, workspace, ctx);
  const weeks = await client.get(ThingsList, { workspace, kind: Week.name, from: 'here' }, ctx);
  const { rows } = await until(weeks.list, list => list.rows.length > 0, ctx);
  assert.equal(rows.length, 1);
  const thing = idOf(Week, rows[0]);
  assert.ok(thing);
  const board = withTicks(await client.get(Week.contract, { workspace, thing }, ctx), 'read');
  assert.equal(board.week.value.plan, null);
  report('PASS: root chat created through Pippi, no explicit Meal Plan role');
  const feed = withTicks(await client.get(AgentConversation, { session, conversation: ROOT_MAIN }, ctx), 'send');
  assert.deepEqual(await ask(feed, create), { app });
  await until(board.week, value => value.plan !== null, deadline());
  assert.deepEqual(board.week.value.plan, {
    menu: [{ day: 'Tuesday', dinner: 'Bean tacos' }],
    shopping: [{ item: 'Beans', checked: false }, { item: 'Limes', checked: false }],
  });
  if (stopped) return;
  const { widget } = await ask(feed, custom);
  assert.match(widget, /^[0-9a-f-]{36}$/);
  await signIn(client, base, session, widget);
  const timeout = AbortSignal.timeout(120_000);
  async function waitingFor(name) {
    stage = `waiting for ${name}`;
    while (!stopped && !existsSync(file('stop'))) {
      if (name === 'edit' && existsSync(file('edit'))) return true;
      await sleep(100, undefined, { signal: timeout });
    }
    return false;
  }
  if (!selfCheck && !await waitingFor('edit')) return;
  await ask(feed, update);
  await until(board.week, ({ plan }) => plan?.menu.some(row => row.day === 'Tuesday' && row.dinner === 'Lentil curry') &&
    plan.shopping.some(row => row.item === 'Lentils' && !row.checked), deadline());
  report('PASS: live dinner and shopping list edit');
  if (!selfCheck) {
    writeFileSync(file('edited'), '', privateFile);
    await waitingFor('stop');
  }
}

async function run() {
  const { HOME, TMPDIR, PIP_PLUGIN_ROOT, MEAL_PLAN_PLUGIN_ROOT } = process.env;
  assert.ok(HOME === TMPDIR && /^\/tmp\/pip-journey\.[a-zA-Z0-9]+$/.test(HOME));
  assert.ok(isAbsolute(dir));
  const info = lstatSync(dir);
  assert.ok(info.isDirectory() && info.uid === process.getuid() && (info.mode & 0o777) === 0o700);
  assert.equal(readdirSync(dir).length, 0);
  stage = 'plugin roots';
  assert.ok(isAbsolute(PIP_PLUGIN_ROOT) && isAbsolute(MEAL_PLAN_PLUGIN_ROOT));
  const { Week } = await import(pathToFileURL(join(MEAL_PLAN_PLUGIN_ROOT, 'contract.ts')));
  stage = 'disposable Pi startup';
  const plugins = [PIP_PLUGIN_ROOT, MEAL_PLAN_PLUGIN_ROOT, TEST_MODEL_PROVIDER];
  const server = await testServer({ plugins, idleMs: 150_000 }, deadline());
  try {
    await journey(server, Week);
    stage = 'disposable Pi cleanup';
  } finally {
    rmSync(file('start.url'), { force: true });
    await server.close(deadline());
  }
  assert.equal(server.errors.length, 0);
  assert.equal(server.pageErrors.length, 0);
  assert.ok(!existsSync(server.dataDir));
  report('PASS: disposable Pi stopped');
}

run().catch(() => {
  report(`FAIL: ${stage}`);
  process.exitCode = 1;
});
