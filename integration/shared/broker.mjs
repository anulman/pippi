import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { pippiHost } from '../../plugins/pippi/plugin.ts';
import { compatibleBroker, hostProtocol } from '../../plugins/pippi/launch.ts';
import { Chat } from '../../plugins/pippi/chat.ts';
import { resolve } from 'node:path';
import * as sdk from '@earendil-works/pi-roam/v1';
import * as providers from '@earendil-works/pi-roam/v1/providers';
import { SessionModels } from '@earendil-works/pi-roam/v1/providers';
import { Mentions } from '@earendil-works/pi-roam/v1/mentions';
import * as sessions from '@earendil-works/pi-roam/v1/sessions';
import * as widgets from '@earendil-works/pi-roam/v1/html-widgets';
import { owner, testServer } from '@earendil-works/pi-roam/v1/testing';
import { AppScopes, discoverApps, serveAppScopes } from '../../plugins/pippi/discovery.ts';
import { relayScope, AppScopes as RelayScopes } from '../../examples/engineering/plugin.ts';
import { mealScope, AppScopes as MealScopes, Week, WeekLink } from '../../examples/meal-plan/contract.ts';

const { ModelProviderModels } = await import(resolve(process.env.PI_ROAM_ROOT, 'dist/plugins/providers/own.js'));
const { BACKGROUND_CONTEXT: ctx, PI_WORKSPACE, Workspace, withTicks, until, uuidv7 } = sdk;
const channels = new Map();
const errors = [];
const views = [];
const chats = new Map();
const streams = new Map();
const savedSelection = new Map();
async function snapshot(key, ready) {
  for (let i = 0; i < 250; i++) {
    const state = chats.get(key);
    if (state && ready(state)) return state;
    await delay(20);
  }
  throw Error('Chat update timed out');
}
const pippiPipe = {
  async postMessage({ key, data, chat }) {
    if (chat) {
      const packet = Buffer.from(chat, 'base64');
      if (packet[0] === 64) {
        const stream = packet.toString('ascii', 1, 37);
        streams.get(stream)[0].send(packet.subarray(37));
        return;
      }
      const snapshot = JSON.parse(packet.toString());
      if (snapshot.stream && !streams.has(snapshot.stream)) streams.set(snapshot.stream, sdk.memoryLinkPair());
      chats.set(key, snapshot);
      return;
    }
    const pipe = channels.get(key);
    if (data) pipe.send(Uint8Array.fromBase64(data));
    else {
      channels.delete(key);
      pipe?.close();
    }
  },
};
const notices = [];
const pippiDevice = { async postMessage(request) { notices.push(request); } };
globalThis.window = { webkit: { messageHandlers: { pippiPipe, pippiDevice } } };
await import('../../broker.js');
const broker = compatibleBroker(window.pippiBroker);
assert.equal(broker.hostProtocol, 1);

async function open(app) {
  const key = uuidv7();
  const [local, remote] = sdk.memoryLinkPair();
  channels.set(key, local);
  local.onMessage(bytes => broker.receive(key, bytes.toBase64()));
  await broker.open(key, app);
  const view = sdk.createHost({ onError: error => errors.push(error.kind) });
  views.push(view);
  view.connect(remote, { principal: { kind: 'server' } }, ctx);
  await view.load([], ctx);
  return { view, key };
}

const server = await testServer({ recording: 'recorded', plugins: [resolve('examples/meal-plan'), resolve('plugins/pippi')] }, ctx);
try {
  const by = await owner(server, ctx);
  const client = await server.client(by, ctx);
  const place = await client.get(Workspace, { workspace: PI_WORKSPACE }, ctx);
  const workspace = place.info.value.workspace;
  const thing = await until((await client.get(WeekLink, {}, ctx)).thing, Boolean, ctx);
  await assert.rejects(broker.open(uuidv7(), 'demo.engineering.app'));
  const provider = uuidv7();
  const model = { model: 'local', name: 'Fixture', reasoning: false, contextWindow: 2048,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } };
  const offers = new Map();
  const picker = sdk.createHost({ address: sdk.Server(), principal: { kind: 'fixture' } });
  views.push(picker);
  const requests = new Set();
  const fixture = sdk.defineFacet(host => {
    host.serve(SessionModels, ({ workspace }, _by, _grant, self) => {
      const offered = self.writable({ rows: [{ provider, name: 'Fixture', at: 0 }], moreAfter: false });
      offers.set(workspace, offered);
      return { listed: self.derive([offered], ([value]) => value), complete: sdk.constant(true),
        providers: self.derive([offered], ([value]) => value.rows.map(row => row.provider)),
        definition() { throw Error(); }, list() { throw Error(); }, typed() { throw Error(); } };
    }, { admit: () => sdk.constant(sdk.allow({})) });
    host.serve(ModelProviderModels, ({ provider }) => {
      requests.add(provider);
      return { providerName: sdk.constant('Demo'), refreshedAt: sdk.constant({ kind: 'never' }), defined: sdk.constant(''),
        models: sdk.constant({ rows: [model], moreAfter: false }) };
    }, { admit: () => sdk.constant(sdk.allow({})) });
  });
  assert.deepEqual((await picker.load([{ name: 'pip.fixture', facet: fixture }], ctx)).failed, []);
  let registryOpens = 0;
  const fixtureClient = {
    root: client.root.bind(client),
    get(type, ...args) {
      if (type === Chat) registryOpens++;
      if (type === SessionModels || type.name === ModelProviderModels.name) return picker.get(type, ...args);
      return client.get(type, ...args);
    },
  };
  const last = (_, app) => ({ read: () => savedSelection.get(app), set: id => savedSelection.set(app, id) });
  const bindAs = (policies, ...protocol) => broker.bind(fixtureClient, by.person, sdk, widgets, sessions, Chat, policies,
    { providers, SessionModels, Mentions, last }, ...protocol);
  const bind = policies => bindAs(policies, hostProtocol);
  const page = sdk.createHost({ onError: error => errors.push(error.kind) });
  views.push(page);
  const third = { id: 'demo.third.app', async bindings() { return []; } };
  const foreign = { id: 'demo.third.foreign', async bindings() { return [{ type: WeekLink, params: {}, read: ['thing'] }]; } };
  const retired = sdk.plugin('retired.plugin').registry('app-scopes', { version: 1 });
  const dupe = { ...third, id: 'demo.third.duplicate' };
  const { failed } = await page.load([
    { name: pippiHost.name, facet: sdk.defineFacet(serveAppScopes) },
    { name: 'meal-plan', facet: sdk.defineFacet((_, self) => self.contribute(MealScopes, [mealScope])) },
    { name: 'demo.engineering', facet: sdk.defineFacet((_, self) => self.contribute(RelayScopes, [relayScope])) },
    { name: 'demo.third', facet: sdk.defineFacet((_, self) => self.contribute(AppScopes, [third, foreign, dupe, dupe])) },
  ], ctx);
  assert.deepEqual(failed, []);
  const scopes = (await page.registry(AppScopes, ctx)).value;
  const listed = new Map([relayScope, mealScope, third, foreign, dupe].map(({ id }) =>
    [id, { plugin: id === mealScope.id ? 'meal-plan' : id.slice(0, id.lastIndexOf('.')), value: { listed: true } }]));
  assert.equal(page.usableRegistry(retired), undefined);
  const mismatch = new Map(listed);
  mismatch.set(mealScope.id, { plugin: 'other', value: { listed: true } });
  assert.equal(discoverApps(mismatch, scopes).has(mealScope.id), false);
  const policies = discoverApps(listed, scopes);
  for (const protocol of [[], [2], ['1']]) {
    bind(policies);
    const active = await open(third.id);
    await bindAs(policies, ...protocol);
    assert.deepEqual(notices.shift(), { version: 1, op: 'incompatible' });
    assert.equal(broker.ready, false);
    assert.equal(channels.has(active.key), false);
    await assert.rejects(broker.open(uuidv7(), third.id));
    await broker.chat('root', { op: 'open' });
    assert.equal(registryOpens, 0);
  }
  bind(policies);
  assert.equal(broker.ready, true);
  await assert.rejects(broker.open(uuidv7(), dupe.id));
  await assert.rejects(broker.open(uuidv7(), pippiHost.app('widget-malformed')));
  await assert.rejects(broker.open(uuidv7(), foreign.id));
  const disposable = await open(third.id);
  await disposable.view.get(sdk.WebScripts, {}, ctx);
  await assert.rejects(broker.open(uuidv7(), 'pi.coding.app'));
  const relay = await open('demo.engineering.app');
  listed.delete(third.id);
  bind(discoverApps(listed, scopes));
  assert.equal(channels.has(disposable.key), false);
  await assert.rejects(broker.open(uuidv7(), third.id));
  const locale = await relay.view.get(sdk.LocaleChoice, {}, ctx);
  await assert.rejects(locale.choose('de', ctx), { code: 'forbidden' });
  const meal = await open('meal.plan.app');
  await assert.rejects(meal.view.get(Week.contract, { workspace, thing: uuidv7() }, ctx), { code: 'forbidden' });
  const board = await meal.view.get(Week.contract, { workspace, thing }, ctx);
  const refreshed = discoverApps(listed, scopes);
  refreshed.set(mealScope.id, { ...mealScope });
  await bind(refreshed);
  assert.equal(channels.has(meal.key), true);
  const edit = withTicks(board, 'write');
  await edit.create({}, ctx);
  await edit.update({ edits: [{ kind: 'add', item: 'lime' }] }, ctx);
  const saved = await until(board.week, value => value.plan?.shopping.length === 1, ctx);
  assert.equal(saved.plan.shopping[0].item, 'lime');
  await broker.chat('root', { op: 'open' });
  const root = await snapshot('root', state => state.selected);
  await broker.chat(meal.key, { op: 'open' });
  const first = await snapshot(meal.key, state => state.stream);
  assert.equal(registryOpens, 2);
  assert.notEqual(first.selected, root.selected);
  assert.deepEqual(first.rows.map(row => row.id), [first.selected]);
  await broker.chat(meal.key, { op: 'select', id: root.selected });
  assert.equal(chats.get(meal.key).selected, first.selected);
  const { stream, selected, conversation } = first;
  const [chat, chatPage] = streams.get(stream);
  chat.onMessage(bytes => broker.chat(meal.key, { op: 'frame', stream, data: bytes.toBase64() }));
  const rich = sdk.createHost({ onError: error => errors.push(error.kind) });
  views.push(rich);
  rich.connect(chatPage, { principal: { kind: 'server' } }, ctx);
  await rich.load([], ctx);
  const scope = { session: selected, conversation };
  const feed = await rich.get(sessions.AgentConversation, scope, ctx);
  await withTicks(feed, 'send').submit({ parts: ['Add lemons'], whenBusy: 'followUp', requestId: uuidv7() }, ctx);
  await until(feed.view, view => view.entries.some(entry => entry.data?.said === 'Add lemons' ||
    entry.model?.[0]?.content?.some?.(part => part.text === 'Add lemons')), ctx);
  assert.equal((await rich.get(sdk.Me, {}, ctx)).me.value.person, by.person);
  const list = await rich.get(sdk.ThingsList, { workspace: selected, kind: sessions.AgentKind.name, from: '' }, ctx, { follow: ['list'] });
  const agent = await rich.get(sessions.AgentKind.contract, { workspace: selected, thing: list.list.value.rows.at(-1).thing }, ctx);
  const choice = await rich.get(sessions.ConversationChoice, scope, ctx);
  assert.equal(choice.archived.value, false);
  await assert.rejects(withTicks(agent, 'configure').setModel({ conversation: '2', model: null }, ctx), { code: 'forbidden' });
  await assert.rejects(withTicks(agent, 'configure').setModel({ model: null }, ctx), { code: 'forbidden' });
  const offering = await rich.get(SessionModels, { workspace: selected, agents: 'own' }, ctx);
  assert.equal(withTicks(offering, 'worker'), undefined);
  await assert.rejects(rich.get(SessionModels, { workspace: root.selected, agents: 'own' }, ctx), { code: 'forbidden' });
  await assert.rejects(rich.get(ModelProviderModels, { provider: uuidv7() }, ctx), { code: 'forbidden' });
  assert.equal(requests.size, 0);
  const models = await rich.get(ModelProviderModels, { provider }, ctx, { follow: ['models'] });
  assert.deepEqual(models.models.value.rows, [model]);
  assert.deepEqual([...requests], [provider]);
  offers.get(selected).set({ rows: [], moreAfter: false });
  await until(models.state, state => state.kind !== 'live', sdk.withAbortSignal(AbortSignal.timeout(3000), ctx));
  await assert.rejects(rich.get(ModelProviderModels, { provider }, ctx), { code: 'forbidden' });
  await rich.get(Mentions, scope, ctx);
  await assert.rejects(rich.get(sessions.AgentConversation, { ...scope, session: root.selected }, ctx), { code: 'forbidden' });
  await assert.rejects(rich.get(sessions.AgentConversation, { ...scope, conversation: '2' }, ctx), { code: 'forbidden' });
  const marks = await rich.get(sdk.MyMarks, {}, ctx);
  await assert.rejects(marks.set({ workspace: root.selected, row: root.selected, mark: sessions.ReadAt.name, value: 1 }, ctx), { code: 'forbidden' });
  await marks.set({ workspace: selected, row: selected, mark: sessions.ReadAt.name, value: 1 }, ctx);
  await broker.chat(meal.key, { op: 'create' });
  const next = await snapshot(meal.key, state => state.rows.length === 2 && state.stream && state.selected !== first.selected);
  await broker.chat(meal.key, { op: 'failed', stream });
  assert.equal(chats.get(meal.key).stream, next.stream);
  await broker.chat(meal.key, { op: 'select', id: first.selected });
  await broker.chat(meal.key, { op: 'select', id: next.selected });
  await broker.chat(meal.key, { op: 'failed', stream: next.stream });
  const switched = await snapshot(meal.key, state => state.stream && state.stream !== next.stream);
  assert.equal(switched.selected, next.selected);
  await broker.chat(meal.key, { op: 'select', id: first.selected });
  await broker.chat(meal.key, { op: 'close' });
  chats.delete(meal.key);
  await broker.chat(meal.key, { op: 'open' });
  assert.equal((await snapshot(meal.key, state => state.stream)).selected, first.selected);
  const all = await snapshot('root', state => state.rows.some(row => row.id === first.selected));
  assert.equal(all.rows.find(row => row.id === first.selected).origin, 'meal.plan.app');
  assert.equal(savedSelection.get('meal.plan.app'), first.selected);
  await broker.chat('root', { op: 'close' });
  console.log('PASS Pi conversation scope, cross-app refusals, picker withdrawal, send, read marks, create, origins and resume');
  const narrowed = new Map(refreshed);
  narrowed.set(mealScope.id, { ...mealScope, async bindings() { return []; } });
  await bind(narrowed);
  assert.equal(channels.has(meal.key), false);
  assert.equal(channels.has(relay.key), true);
  const counter = await withTicks(place, 'make').makeThing({ kind: widgets.WidgetKind.name,
    name: 'Counter', input: { html: '<h1>Counter</h1>' } }, ctx);
  const widget = await open(pippiHost.app(`widget-${counter.thing}`));
  const ref = await widget.view.get(widgets.WidgetKind.contract, { workspace, thing: counter.thing }, ctx, { follow: 'all' });
  assert.equal(withTicks(ref, 'write'), undefined);
  assert.equal(withTicks(ref, 'source'), undefined);
  const read = withTicks(ref, 'read');
  await read.changeState({ ops: [['s', ['count'], 1]] }, ctx);
  await until(read.widgetState, state => state.value.count === 1, ctx);
  const send = { version: 1, json: '{"choice":"lime"}', requestId: uuidv7() };
  await assert.rejects(read.send(send, ctx), /lives in no session/);
  const source = await client.get(Workspace, { workspace: first.selected }, ctx);
  const form = await withTicks(source, 'make').makeThing({ kind: widgets.WidgetKind.name,
    name: 'Form', input: { html: '<button>Send</button>' } }, ctx);
  const installed = await open(pippiHost.app(`widget-${form.thing}`));
  const surface = await installed.view.get(widgets.WidgetKind.contract,
    { workspace: first.selected, thing: form.thing }, ctx, { follow: 'all' });
  assert.equal(await withTicks(surface, 'read').send(send, ctx), null);
  console.log('PASS installed widget send: home session accepted, Global refused');
  broker.bind(null);
  assert.equal(channels.size, 0);
  assert.deepEqual(notices, []);
  assert.deepEqual(errors, []);
  assert.deepEqual(server.errors, []);
  console.log('PASS packaged Root broker: Meal Plan edits, Relay limits, widget state, sign-out');
} finally {
  broker.bind(null);
  await Promise.all(views.map(view => view.close(ctx)));
  await server.close(ctx);
}
