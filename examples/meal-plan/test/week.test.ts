import assert from "node:assert/strict";
import { copyFile, mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  BACKGROUND_CONTEXT as context, idOf, NO_THING, PI_WORKSPACE, Request, RequestInbox, sessionOf, ShareList,
  ThingsList, until, uuidv7, withTicks, Workspace,
} from "@earendil-works/pi-roam/v1";
import {
  callAnswer, ids, owner, person, TEST_MODEL_PROVIDER, type TestHarness, testHarness, testModelProvider,
  type TestServer, testServer, within,
} from "@earendil-works/pi-roam/v1/testing";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, ROOT_MAIN, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { approveAccess, Reader, Week, WeekLink } from "../contract.ts";

const root = fileURLToPath(new URL("../", import.meta.url));
const filter = { workspace: PI_WORKSPACE, kind: Week.name, from: "here" } as const;

async function fixture(server: TestServer) {
  const admin = await server.client(await owner(server, context), context);
  const pi = withTicks(await admin.get(Workspace, { workspace: PI_WORKSPACE }, context), "share");
  assert.ok(pi);
  const listed = await admin.get(ThingsList, filter, context);
  const { rows } = await until(listed.list, value => value.rows.length > 0, within("seed Meal Plan", context));
  assert.equal(rows.length, 1);
  const thing = idOf(Week, rows[0]);
  assert.ok(thing);
  const params = { workspace: pi.info.value.workspace, thing };
  const board = withTicks(await admin.get(Week.contract, params, context), "write");
  assert.ok(board);
  return { admin, pi, board, params };
}

test("the packaged plugin starts empty, shares live edits and keeps them across a Pi restart", async t => {
  let server = await testServer({}, context);
  t.after(() => server.close(context));
  const target = join(server.userRoot, "meal-plan");
  await mkdir(target, { recursive: true });
  const { files } = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
  for (const name of ["package.json", "README.md", ...files]) await copyFile(join(root, name), join(target, name));
  server = await server.restart(context);
  const { pi, board, params } = await fixture(server);
  assert.equal(board.week.value.plan, null);
  await assert.rejects(board.update({ edits: [{ kind: "add", item: "Milk" }] }, context), { code: "invalid" });
  await board.create({ menu: [{ day: "Monday", dinner: "Soup" }], shopping: ["Lime", "lime"] }, context);
  await assert.rejects(board.update({ edits: [{ kind: "add", item: "  " }] }, context), { code: "invalid" });
  await assert.rejects(board.update({ edits: [{ kind: "meal", day: "Sunday", dinner: "x".repeat(141) }] }, context), { code: "invalid" });
  const editor = await person(server, { name: "Lee" }, context);
  await pi.setRole({ party: { kind: "person", person: editor.person }, thing: params.thing, role: "editor" }, context);
  const peer = await server.client(editor, context);
  const other = withTicks(await peer.get(Week.contract, params, context), "write");
  assert.ok(other);
  await Promise.all([
    board.update({ edits: [{ kind: "meal", day: "Friday", dinner: "Curry" }] }, context),
    other.update({ edits: [{ kind: "check", item: "Lime", checked: true }] }, context),
  ]);
  await until(board.week, value => !!value.plan?.shopping[0].checked, within("checked on both clients", context));
  await until(other.week, value => value.plan?.menu.length === 2, within("both dinners on second client", context));
  await other.create({ shopping: ["Overwrite"] }, context);
  await assert.rejects(other.update({ edits: [
    { kind: "remove", item: "Lime" },
    { kind: "meal", day: "Monday", dinner: "Toast", previous: "Stew" },
  ] }, context), { code: "invalid" });
  const expected = {
    menu: [{ day: "Monday", dinner: "Soup" }, { day: "Friday", dinner: "Curry" }],
    shopping: [{ item: "Lime", checked: true }],
  };
  assert.deepEqual(board.week.value.plan, expected);
  assert.deepEqual(other.week.value.plan, expected);
  assert.deepEqual(server.errors, []);
  server = await server.restart(context);
  const restarted = await fixture(server);
  assert.equal(restarted.params.thing, params.thing);
  assert.deepEqual(restarted.board.week.value.plan, expected);
  const clear = { kind: "meal", day: "Friday", dinner: "", previous: "Curry" } as const;
  await restarted.board.update({ edits: [clear, clear, { kind: "remove", item: "Lime" }] }, context);
  await restarted.board.update({ edits: [clear, { kind: "add", item: "  Pears  " }] }, context);
  assert.deepEqual(restarted.board.week.value.plan, {
    menu: [{ day: "Monday", dinner: "Soup" }], shopping: [{ item: "Pears", checked: false }],
  });
  assert.deepEqual(server.errors, []);
});

async function call(h: TestHarness, code: string) {
  h.respond([
    fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
    fauxAssistantMessage([fauxText("Done.")]),
  ]);
  assert.equal((await h.ask("Plan the week.", context)).status, "done");
  const result = h.results().at(-1);
  assert.ok(result);
  return result.text;
}

test("a session needs a role on Meal Plan, including after its previous successful call", async t => {
  const server = await testServer({ plugins: [root, TEST_MODEL_PROVIDER] }, context);
  let agent: TestHarness | undefined;
  t.after(async () => {
    try { await agent?.close(context); } finally { await server.close(context); }
  });
  const { pi, board, params: { thing } } = await fixture(server);
  agent = await testHarness(server, { plugins: [root] }, context);
  const party = { kind: "agent", session: sessionOf(agent.workspace) } as const;
  const create = 'return await tools.meal__plan__week__create({menu:[{day:"Tuesday", dinner:"Tacos"}], shopping:["Beans"]})';
  assert.match(await call(agent, create), /share Meal Plan/);
  assert.equal(board.week.value.plan, null);
  await pi.setRole({ party, thing, role: "editor" }, context);
  assert.match(await call(agent, create), /Tacos/);
  const edit = 'return await tools.meal__plan__week__update({edits:[{kind:"check", item:"Beans", checked:true}]})';
  assert.match(await call(agent, edit), /"checked":\s*true/);
  await until(board.week, value => !!value.plan?.shopping[0].checked, within("agent change on client", context));
  const read = 'return await tools.meal__plan__week__read({})';
  await pi.setRole({ party, thing, role: "viewer" }, context);
  await pi.setRoleExtra({ party, thing, extra: Reader.name, on: true }, context);
  assert.match(await call(agent, read), /Tacos/);
  assert.match(await call(agent, edit), /but not write/);
  await pi.setRole({ party, thing, role: "none" }, context);
  assert.match(await call(agent, read), /share Meal Plan/);
  assert.match(await call(agent, edit), /share Meal Plan/);
  assert.deepEqual(server.errors, []);
});

test("a person may decline, grant reading or grant editing only to the asking chat", async t => {
  const server = await testServer({ leaveOut: ["runner"], plugins: [root, TEST_MODEL_PROVIDER] }, context);
  let agent: TestHarness | undefined;
  t.after(async () => {
    try { await agent?.close(context); } finally { await server.close(context); }
  });
  const { admin, pi, params } = await fixture(server);
  agent = await testHarness(server, { plugins: [root] }, context);
  const inbox = await admin.get(RequestInbox, {}, context);
  const shares = await admin.get(ShareList, params, context);
  const global = await admin.get(ShareList, { workspace: params.workspace, thing: NO_THING }, context);
  const globalBefore = await until(global.list, () => true, context);
  const { session } = agent;
  const chat = withTicks(await admin.get(Workspace, { workspace: session }, context), "share");
  assert.ok(chat);
  const editor = await person(server, { name: "Pat" }, context);
  await chat.setRole({ party: { kind: "person", person: editor.person }, role: "editor" }, context);
  const peer = await server.client(editor, context);
  const members = async () => (await until(shares.list, () => true, context)).rows;
  const before = await members();
  const read = 'return await tools.meal__plan__week__read({})';
  const create = 'return await tools.meal__plan__week__create({shopping:["Bean sprouts"]})';
  const ask = (access: string) => `return await tools.meal__plan__week__ask_access({access:"${access}"})`;
  const latest = async () => {
    const { rows } = await inbox.actionablePage({ limit: 10 }, context);
    assert.equal(rows.length, 1);
    const [row] = rows;
    assert.equal(row.type, "meal.plan.access");
    assert.equal(row.workspace, session);
    assert.equal(row.conversation?.session, session);
    return row;
  };
  assert.match(await call(agent, ask("admin")), /Validation failed/);
  assert.match(await call(agent,
    'return await tools.meal__plan__week__ask_access({access:"edit", session:"another"})'), /Validation failed/);
  assert.equal(await inbox.count({}, context), 0);
  assert.match(await call(agent, ask("edit")), /open/);
  const denied = await latest();
  assert.deepEqual(denied.input, { access: "edit" });
  await assert.rejects(peer.root(ctx => approveAccess(denied.request, ctx), context), { code: "forbidden" });
  const request = withTicks(await admin.get(Request, { request: denied.request }, context), "respond");
  assert.ok(request);
  assert.equal((await request.decline({}, context))?.kind, "declined");
  await assert.rejects(admin.root(ctx => approveAccess(denied.request, ctx), context), { code: "forbidden" });
  assert.deepEqual(await members(), before);
  assert.match(await call(agent, read), /ask_access/);
  assert.match(await call(agent, ask("read")), /open/);
  const reading = await latest();
  await admin.root(ctx => approveAccess(reading.request, ctx), context);
  assert.equal(await inbox.count({}, context), 0);
  assert.ok(chat.info.value.present && chat.info.value.private);
  assert.match(await call(agent, read), /"plan":\s*null/);
  assert.match(await call(agent, create), /but not write/);
  assert.match(await call(agent, ask("read")), /already/);
  assert.match(await call(agent, ask("edit")), /open/);
  const editing = await latest();
  await admin.root(ctx => approveAccess(editing.request, ctx), context);
  assert.match(await call(agent, create), /Bean sprouts/);
  const row = (await members()).find(row => row.party.kind === "agent");
  assert.deepEqual(row?.party, { kind: "agent", session });
  assert.equal(row?.role, "editor");
  assert.deepEqual(row?.extras, [Reader.name]);
  assert.equal(row?.by.kind, "person");
  assert.match(await call(agent, ask("edit")), /already/);
  assert.equal(await inbox.count({}, context), 0);
  const party = { kind: "agent", session } as const;
  await pi.setRole({ party, thing: params.thing, role: "none" }, context);
  assert.match(await call(agent, ask("read")), /open/);
  const pending = await latest();
  await pi.setRole({ party, thing: params.thing, role: "editor" }, context);
  const stronger = await members();
  await admin.root(ctx => approveAccess(pending.request, ctx), context);
  assert.deepEqual(await members(), stronger);
  assert.deepEqual(await until(global.list, () => true, context), globalBefore);
  assert.deepEqual(server.errors, []);
});

test("sharing the thing alone grants live read access without exposing the Global workspace", async t => {
  const server = await testServer({ plugins: [root] }, context);
  t.after(() => server.close(context));
  const { pi, board, params } = await fixture(server);
  await board.create({ shopping: ["Peas"] }, context);
  const guest = await person(server, { name: "Sam" }, context);
  const client = await server.client(guest, context);
  const link = await client.get(WeekLink, {}, context);
  assert.equal(link.thing.value, null);
  await assert.rejects(client.get(Week.contract, params, context), { code: "forbidden" });
  const party = { kind: "person", person: guest.person } as const;
  const { thing } = params;
  await pi.setRole({ party, thing, role: "viewer" }, context);
  await pi.setRoleExtra({ party, thing, extra: Reader.name, on: true }, context);
  await until(link.thing, id => id === thing, within("reader link", context));
  const place = await client.get(Workspace, { workspace: PI_WORKSPACE }, context);
  assert.equal(place.info.value.present, false);
  assert.equal(place.info.value.workspace, params.workspace);
  const ref = await client.get(Week.contract, params, context);
  assert.equal(withTicks(ref, "write"), undefined);
  assert.deepEqual(withTicks(ref, "read")?.week.value.plan?.shopping, [{ item: "Peas", checked: false }]);
  await pi.setRole({ party, thing, role: "none" }, context);
  await until(link.thing, id => id === null, within("lost reader link", context));
  await assert.rejects(client.get(Week.contract, params, context), { code: "forbidden" });
  assert.deepEqual(server.errors, []);
});

test("Pi notifies the asking conversation and its agent retries without another prompt", async t => {
  if (Number.parseInt(process.versions.node) < 26) return t.skip("The Pi Roam worker requires Node 26.15.1 or newer.");
  const server = await testServer({ plugins: [root, TEST_MODEL_PROVIDER] }, context);
  t.after(() => server.close(context));
  const { admin, board, params: { workspace } } = await fixture(server);
  const by = await owner(server, context);
  const provider = await testModelProvider(server, { workspace, by, script: [
    callAnswer("codemode", { code: 'return await tools.meal__plan__week__ask_access({access:"edit"})' }),
    "Waiting for Meal Plan.",
    callAnswer("codemode", { code: 'return await tools.meal__plan__week__create({shopping:["Milk"]})' }),
    "Done.",
  ] }, context);
  const chat = await server.host.root(async ctx => makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, {
    workspace, by: { kind: "person", person: by.person }, name: "Dinner",
    input: { model: { provider, model: ids.model("faux-1"), thinking: "off" }, location: null },
  }, ctx), context);
  const session = sessionOf(chat.workspace);
  const feed = withTicks(await admin.get(AgentConversation, { session, conversation: ROOT_MAIN }, context), "send");
  assert.ok(feed);
  const inbox = await admin.get(RequestInbox, {}, context);
  await feed.submit({ parts: ["Add milk."], whenBusy: "followUp", requestId: uuidv7() }, context);
  const waiting = within("inline request card", context);
  for (;;) {
    const revision = inbox.revision.value;
    const [row] = (await inbox.actionablePage({ limit: 1 }, waiting)).rows;
    if (row?.conversation?.entry) {
      assert.equal(row.conversation.session, session);
      assert.equal(row.conversation.key, ROOT_MAIN);
      assert.equal(board.week.value.plan, null);
      await admin.root(ctx => approveAccess(row.request, ctx), context);
      break;
    }
    await until(inbox.revision, next => next !== revision, waiting);
  }
  const week = await until(board.week, value => !!value.plan, within("retry after settlement", context));
  assert.deepEqual(week.plan?.shopping, [{ item: "Milk", checked: false }]);
  assert.deepEqual(server.errors, []);
});

test("turning off chat access blocks a pending approval and subsequent requests", async t => {
  const { Chat } = await import("../../../plugins/pippi/chat.ts");
  const plugins = [root, fileURLToPath(new URL("../../../plugins/pippi/", import.meta.url))];
  const server = await testServer({ leaveOut: ["runner"], plugins: [...plugins, TEST_MODEL_PROVIDER] }, context);
  t.after(() => server.close(context));
  const { admin, params } = await fixture(server);
  const agent = await testHarness(server, { plugins }, context);
  t.after(() => agent.close(context));
  const chat = await admin.get(Chat, { app: "" }, context);
  const inbox = await admin.get(RequestInbox, {}, context);
  const shares = await admin.get(ShareList, params, context);
  const before = await until(shares.list, () => true, context);
  const ask = 'return await tools.meal__plan__week__ask_access({access:"edit"})';
  assert.match(await call(agent, ask), /open/);
  const { rows: [pending] } = await inbox.actionablePage({ limit: 10 }, context);
  await chat.membership({ app: "meal.plan.app", installed: true, policy: "off" }, context);
  await assert.rejects(admin.root(ctx => approveAccess(pending.request, ctx), context), { code: "forbidden" });
  assert.deepEqual(await until(shares.list, () => true, context), before);
  assert.match(await call(agent, ask), /disabled/);
  assert.equal(await inbox.count({}, context), 1);
});
