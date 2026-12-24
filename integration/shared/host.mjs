import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createHost, ipcLink, memoryLinkPair } from '@earendil-works/chord';
import {
  BACKGROUND_CONTEXT as ctx, LocaleChoice, PI_WORKSPACE, Workspace, until, withAbortSignal, withTicks,
} from '@earendil-works/pi-roam/v1';
import { owner, testServer } from '@earendil-works/pi-roam/v1/testing';
import { contractBinding } from '../../client/runtime/binding.mjs';
import { createReaderHost } from '../../client/runtime/host.mjs';

const root = process.env.MEAL_PLAN_PLUGIN_ROOT ?? fileURLToPath(new URL('../../examples/meal-plan/', import.meta.url));
const { Week, WeekLink } = await import(pathToFileURL(join(root, 'contract.ts')));
const errors = [];
const onError = error => errors.push(error);
const deadline = () => withAbortSignal(AbortSignal.timeout(15_000), ctx);
const rootParams = { workspace: PI_WORKSPACE };

async function connect(link) {
  const view = createHost({ onError });
  view.connect(link, { principal: { kind: 'server' } }, ctx);
  await view.load([], ctx);
  return view;
}

async function reader(count) {
  const view = await connect(ipcLink(process));
  try {
    const thing = (await view.get(WeekLink, {}, deadline())).thing.value;
    const place = await view.get(Workspace, rootParams, deadline(), { follow: ['children'] });
    assert.deepEqual(place.children.value, []);
    const { workspace } = place.info.value;
    assert.deepEqual(place.info.value, { present: false, workspace, name: '', kind: '', parent: null, opensWith: null });
    assert.equal(place.setName, undefined);
    await assert.rejects(view.get(Week.contract, { workspace, thing: crypto.randomUUID() }, deadline()), { code: 'forbidden' });
    await assert.rejects(view.get(Workspace, { workspace }, deadline()), { code: 'forbidden' });
    const week = await view.get(Week.contract, { workspace, thing }, deadline());
    assert.equal(withTicks(week, 'write'), undefined);
    const state = withTicks(week, 'read').week;
    assert.equal(state.value.plan, null);
    process.send('ready');
    const { plan } = await until(state, value => value.plan?.shopping.length === count, deadline());
    assert.deepEqual(plan.shopping.map(row => row.item), ['Peas', 'Lime'].slice(0, count));
    assert.deepEqual(errors, []);
  } finally {
    await view.close(ctx);
  }
}

function openReader(host, count) {
  const child = fork(new URL(import.meta.url), [String(count)], { serialization: 'advanced' });
  const exited = once(child, 'exit');
  const ready = new Promise(resolve => child.on('message', message => {
    if (message === 'ready') resolve();
  }));
  host.accept(ipcLink(child));
  return { ready: Promise.race([ready, exited.then(() => assert.fail('Reader exited before ready'))]), exited };
}

async function shared() {
  const server = await testServer({ plugins: [root], recording: 'recorded' }, ctx);
  let host, editor, writer, relay, viewer;
  try {
    const by = await owner(server, ctx);
    const baseline = server.count('chord.links.open');
    const client = await server.client(by, ctx);
    const workspace = (await client.get(Workspace, rootParams, ctx)).info.value.workspace;
    const thing = await until((await client.get(WeekLink, {}, ctx)).thing, Boolean, deadline());
    const params = { workspace, thing };
    const admission = { caller: { kind: 'person', person: by.person } };
    const week = { type: Week.contract, params, admission, read: ['name', 'week'] };
    assert.throws(() => contractBinding({ ...week, read: ['week'] }), /unrequested state/);
    assert.throws(() => contractBinding({ ...week, read: ['name'], allow: ['update'] }), /unrequested state/);
    assert.throws(() => contractBinding({ ...week, allow: ['missing'] }), /Unknown contract member/);
    assert.throws(() => contractBinding({ ...week, type: Workspace }), /Unsupported/);
    const language = contractBinding({ type: LocaleChoice, params: {}, read: ['pick'] });
    relay = await createReaderHost({ client, bindings: [language], onError }, ctx);
    const [local, remote] = memoryLinkPair();
    relay.accept(local);
    viewer = await connect(remote);
    const choice = await viewer.get(LocaleChoice, {}, deadline());
    await assert.rejects(choice.choose('de', deadline()), { code: 'forbidden' });
    const unrelated = viewer.hold(Week.contract, params, ctx);
    const denied = await until(unrelated.state, state => state.kind !== 'loading', deadline());
    assert.equal(denied.kind, 'failed');
    assert.equal(denied.cause.kind, 'waiting');
    unrelated.release();
    const bindings = [
      contractBinding({ type: WeekLink, params: {}, admission: {}, read: ['thing'] }),
      { type: Workspace, params: rootParams, admission: { workspace } },
      contractBinding(week),
    ];
    host = await createReaderHost({ client, bindings, onError }, ctx);
    const first = openReader(host, 1);
    const second = openReader(host, 2);
    await Promise.all([first.ready, second.ready]);
    assert.equal(server.count('chord.links.open'), baseline + 1);
    const board = withTicks(await client.get(Week.contract, params, ctx), 'write');
    await board.create({ shopping: ['Peas'] }, ctx);
    assert.deepEqual(await first.exited, [0, null]);

    const edit = contractBinding({ ...week, allow: ['update'] });
    editor = await createReaderHost({ client, bindings: [edit], onError }, ctx);
    const [a, b] = memoryLinkPair();
    editor.accept(a);
    writer = await connect(b);
    const editable = withTicks(await writer.get(Week.contract, params, deadline()), 'write');
    await assert.rejects(editable.create({ shopping: ['No'] }, deadline()), { code: 'forbidden' });
    await editable.update({ edits: [{ kind: 'add', item: 'Lime' }] }, deadline());
    assert.deepEqual(await second.exited, [0, null]);
    assert.deepEqual(errors, []);
    assert.equal(server.count('chord.links.open'), baseline + 1);
    assert.deepEqual(server.errors, []);
    console.log('PASS: two IPC readers, one authenticated client, isolated grants and live updates');
  } finally {
    await viewer?.close(ctx);
    await relay?.close(ctx);
    await writer?.close(ctx);
    await editor?.close(ctx);
    await host?.close(ctx);
    await server.close(ctx);
  }
}

if (process.send) await reader(Number(process.argv[2]));
else await shared();
