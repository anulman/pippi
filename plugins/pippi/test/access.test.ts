import assert from "node:assert/strict";
import { resolve } from "node:path";
import test from "node:test";
import {
  BACKGROUND_CONTEXT, type IdOf, PI_WORKSPACE, withAbortSignal, withTicks, Workspace, until,
} from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { owner, person, testServer, within } from "@earendil-works/pi-roam/v1/testing";
import { Week, WeekLink } from "../../../examples/meal-plan/contract.ts";
import { Agenda } from "../../../integration/calendar/plugin.ts";
import { ChatRegistry } from "../chat-server.ts";
import { WidgetKind } from "@earendil-works/pi-roam/v1/html-widgets";
import { Chat, ChatContext, widgetApp, WidgetEditing } from "../chat.ts";

const plugins = [resolve(import.meta.dirname, ".."), resolve(import.meta.dirname, "../../../examples/meal-plan")];
const meal = "meal.plan.app";

test("private Pip and Meal chats edit the live week without a persistent Editor grant", { timeout: 45000 }, async t => {
  const ctx = withAbortSignal(t.signal, BACKGROUND_CONTEXT);
  const server = await testServer({ plugins }, ctx);
  t.after(() => server.close(BACKGROUND_CONTEXT));
  assert.deepEqual(server.errors, []);
  const by = await owner(server, ctx);
  const client = await server.client(by, ctx);
  const global = withTicks(await client.get(Workspace, { workspace: PI_WORKSPACE }, ctx), "share");
  assert.ok(global);
  const link = await client.get(WeekLink, {}, ctx);
  const thing = await until(link.thing, id => !!id, within("Meal Plan", ctx));
  assert.ok(thing);
  const board = withTicks(await client.get(Week.contract, { workspace: PI_WORKSPACE, thing }, ctx), "read");
  assert.ok(board);
  const root = await client.get(Chat, { app: "" }, ctx);
  async function newAgent(app: string) {
    const { id: session } = await (await client.get(Chat, { app }, ctx)).create({}, ctx);
    const worker = await server.client({ kind: "worker", session }, ctx);
    assert.equal((await worker.get(ChatContext, {}, ctx)).origin.value, app);
    const agent = withTicks(await worker.get(Week.contract, { workspace: session, thing: thing! }, ctx), "pippiChat");
    assert.ok(agent);
    return { agent, session, worker };
  }
  const { agent, session, worker } = await newAgent("");
  const inApp = await newAgent(meal);
  const elsewhere = await newAgent(CodingApp);
  const edit: import("../../../examples/meal-plan/contract.ts").ChatOperation = { op: "update", input: { edits: [{ kind: "meal", day: "Monday", dinner: "Lentil soup" }] } };
  assert.equal(await agent.policy({}, ctx), "auto");
  await agent.chat({ op: "create", input: {} }, ctx);
  await inApp.agent.chat(structuredClone(edit), ctx);
  await until(board.week, value => value.plan?.menu[0]?.dinner === "Lentil soup", within("dinner", ctx));
  const refused = async (caller: typeof agent) => assert.rejects(caller.chat({ op: "read" }, ctx), { code: "forbidden" });
  await refused(elsewhere.agent);
  await root.membership({ app: meal, installed: false }, ctx);
  await refused(agent);
  await refused(inApp.agent);
  for (const policy of ["ask", "off", "auto"] as const) {
    await root.membership({ app: meal, installed: true, policy }, ctx);
    assert.equal(await agent.policy({}, ctx), policy);
  }
  const guest = await person(server, { name: "Guest" }, ctx);
  const share = withTicks(await client.get(Workspace, { workspace: session }, ctx), "share");
  assert.ok(share);
  await share.setRole({ party: { kind: "person", person: guest.person }, role: "participant" }, ctx);
  await refused(agent);
  const party = { kind: "agent", session: inApp.session } as const;
  await global.setRole({ party, thing, role: "viewer" }, ctx);
  await refused(inApp.agent);
  await global.setRole({ party, thing, role: "none" }, ctx);
  await assert.rejects(inApp.worker.get(Week.contract, { workspace: inApp.session, thing }, ctx));
  assert.equal(withTicks(await worker.get(Week.contract, { workspace: session, thing }, ctx), "write"), undefined);
  assert.deepEqual(server.errors, []);
});

test("Pip can edit both installed apps; a federated chat can edit only its own", { timeout: 30000 }, async t => {
  const ctx = withAbortSignal(t.signal, BACKGROUND_CONTEXT);
  const server = await testServer({ plugins: [...plugins, resolve(import.meta.dirname, "../../../integration/calendar")] }, ctx);
  t.after(() => server.close(BACKGROUND_CONTEXT));
  assert.deepEqual(server.errors, []);
  const client = await server.client(await owner(server, ctx), ctx);
  const root = await client.get(Chat, { app: "" }, ctx);
  const policies = await until(root.policies, () => true, ctx);
  assert.deepEqual(policies, { [meal]: "auto", "test.calendar.app": "auto" });
  const registry = await server.host.get(ChatRegistry, {}, ctx);
  const installed = await until(registry.members, () => true, ctx);
  const agenda = installed.find(row => row.app === "test.calendar.app")!.thing as IdOf<typeof Agenda>;
  const week = installed.find(row => row.app === meal)!.thing as IdOf<typeof Week>;
  const calendar = withTicks(await client.get(Agenda.contract, { workspace: PI_WORKSPACE, thing: agenda }, ctx), "write")!;
  for (const app of ["", meal, "test.calendar.app"]) {
    const { id: session } = await (await client.get(Chat, { app }, ctx)).create({}, ctx);
    const worker = await server.client({ kind: "worker", session }, ctx);
    const schedule = withTicks(await worker.get(Agenda.contract, { workspace: session, thing: agenda }, ctx), "pippiChat")!;
    const plan = withTicks(await worker.get(Week.contract, { workspace: session, thing: week }, ctx), "pippiChat")!;
    const dinner = plan.chat({ op: "create", input: {} }, ctx);
    if (app === "test.calendar.app") await assert.rejects(dinner, { code: "forbidden" });
    else await dinner;
    const appointment = schedule.schedule({ name: app || "Pip" }, ctx);
    if (app === meal) await assert.rejects(appointment, { code: "forbidden" });
    else await appointment;
    assert.equal(calendar.event.value, app === "test.calendar.app" ? app : "Pip");
  }
  assert.deepEqual(server.errors, []);
});

test("private root and widget chats edit the installed widget in place", { timeout: 30000 }, async t => {
  const ctx = withAbortSignal(t.signal, BACKGROUND_CONTEXT);
  const server = await testServer({ plugins }, ctx);
  t.after(() => server.close(BACKGROUND_CONTEXT));
  const client = await server.client(await owner(server, ctx), ctx);
  const root = await client.get(Chat, { app: "" }, ctx);
  const { id } = await root.create({}, ctx);
  const place = withTicks(await client.get(Workspace, { workspace: id }, ctx), "make", "share")!;
  const make = async (name: string) => (await place.makeThing({ kind: WidgetKind.name, name, input: { html: "<button>Count</button>" } }, ctx)).thing;
  const widget = await make("My Counter");
  const sibling = await make("Private");
  const app = widgetApp(widget);
  const editing = async (app: string) => {
    const { id: session } = await (await client.get(Chat, { app }, ctx)).create({}, ctx);
    const worker = await server.client({ kind: "worker", session }, ctx);
    return worker.get(WidgetEditing, {}, ctx);
  };
  const pip = await editing("");
  await root.membership({ app, installed: true }, ctx);
  const leaf = await editing(app);
  assert.deepEqual(await pip.apply({ op: "list" }, ctx), { apps: [{ widget, name: "My Counter" }] });
  const edit = { op: "edit", widget, edits: [{ old: "Count", new: "Increment" }] } as const;
  await leaf.apply({ ...edit, edits: [...edit.edits] }, ctx);
  assert.equal((await pip.apply({ op: "read", widget }, ctx)).html, "<button>Increment</button>");
  await pip.apply({ op: "edit", widget, edits: [{ old: "Increment", new: "Add one" }] }, ctx);
  assert.equal((await leaf.apply({ op: "read", widget }, ctx)).html, "<button>Add one</button>");
  await assert.rejects(pip.apply({ op: "read", widget: sibling }, ctx), { code: "forbidden" });
  await assert.rejects((await editing(meal)).apply({ op: "read", widget }, ctx), { code: "forbidden" });
  const source = await server.client({ kind: "worker", session: id }, ctx);
  const local = await source.get(WidgetEditing, {}, ctx);
  const party = { kind: "agent", session: id } as const;
  assert.equal((await local.apply({ op: "read", widget }, ctx)).html, "<button>Add one</button>");
  for (const role of ["viewer", "none"] as const) {
    await place.setRole({ party, thing: widget, role }, ctx);
    await assert.rejects(local.apply({ op: "read", widget }, ctx), { code: "forbidden" });
    await assert.rejects(local.apply({ op: "edit", widget, edits: [{ old: "Add one", new: "Add two" }] }, ctx), { code: "forbidden" });
  }
  assert.equal((await leaf.apply({ op: "read", widget }, ctx)).html, "<button>Add one</button>");
  await root.membership({ app, installed: false }, ctx);
  await assert.rejects(leaf.apply({ op: "read", widget }, ctx), { code: "forbidden" });
  assert.deepEqual(server.errors, []);
});

test("a private widget chat loses delegated access when its agents lose their role", { timeout: 30000 }, async t => {
  const ctx = withAbortSignal(t.signal, BACKGROUND_CONTEXT);
  const server = await testServer({ plugins }, ctx);
  t.after(() => server.close(BACKGROUND_CONTEXT));
  const client = await server.client(await owner(server, ctx), ctx);
  const root = await client.get(Chat, { app: "" }, ctx);
  const { id } = await root.create({}, ctx);
  const source = withTicks(await client.get(Workspace, { workspace: id }, ctx), "make")!;
  const { thing: widget } = await source.makeThing({ kind: WidgetKind.name, name: "Counter", input: { html: "Count" } }, ctx);
  const app = widgetApp(widget);
  await root.membership({ app, installed: true }, ctx);
  const { id: session } = await (await client.get(Chat, { app }, ctx)).create({}, ctx);
  const chat = withTicks(await client.get(Workspace, { workspace: session }, ctx), "share")!;
  const worker = await server.client({ kind: "worker", session }, ctx);
  const edits = await worker.get(WidgetEditing, {}, ctx);
  const party = { kind: "agent", session } as const;
  const list = async () => (await edits.apply({ op: "list" }, ctx)).apps;
  assert.deepEqual(await list(), [{ widget, name: "Counter" }]);
  await chat.setRole({ party, role: "none" }, ctx);
  assert.deepEqual(await list(), []);
  await assert.rejects(edits.apply({ op: "read", widget }, ctx), { code: "forbidden" });
  await assert.rejects(edits.apply({ op: "edit", widget, edits: [{ old: "Count", new: "Add" }] }, ctx), { code: "forbidden" });
  const other = await server.client({ kind: "worker", session: (await root.create({}, ctx)).id }, ctx);
  const reader = await other.get(WidgetEditing, {}, ctx);
  assert.equal((await reader.apply({ op: "read", widget }, ctx)).html, "Count");
  assert.deepEqual(server.errors, []);
});
