import assert from "node:assert/strict";
import { resolve } from "node:path";
import test from "node:test";
import { BACKGROUND_CONTEXT, withAbortSignal, withTicks, Workspace } from "@earendil-works/pi-roam/v1";
import { builtInPlugin, owner, TEST_MODEL_PROVIDER, testHarness, testServer } from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { WidgetKind } from "@earendil-works/pi-roam/v1/html-widgets";
import { ChatRegistry } from "../chat-server.ts";
import { Chat, widgetApp, WidgetEditing } from "../chat.ts";

const plugin = resolve(import.meta.dirname, "..");
const plugins = [plugin, builtInPlugin("html-widgets"), builtInPlugin("mentions")];

test("widget chats prefer Pi permissions and keep private delegation separate", { timeout: 45000 }, async t => {
  const ctx = withAbortSignal(t.signal, BACKGROUND_CONTEXT);
  const server = await testServer({ plugins: [plugin, TEST_MODEL_PROVIDER] }, ctx);
  t.after(() => server.close(BACKGROUND_CONTEXT));
  const by = await owner(server, ctx);
  const client = await server.client(by, ctx);
  const root = await client.get(Chat, { app: "" }, ctx);
  const { id: source } = await root.create({}, ctx);
  const place = withTicks(await client.get(Workspace, { workspace: source }, ctx), "make", "share")!;
  const { thing: widget } = await place.makeThing({ kind: WidgetKind.name, name: "List", input: { html: "List" } }, ctx);
  const app = widgetApp(widget);
  const chat = await testHarness(server, { plugins }, ctx);
  t.after(() => chat.close(BACKGROUND_CONTEXT));
  const registry = await server.host.get(ChatRegistry, {}, ctx);
  await registry.bind({ app, id: chat.session, creator: by.person }, ctx);
  const session = chat.session;
  const sharing = withTicks(await client.get(Workspace, { workspace: session }, ctx), "share")!;
  await sharing.setPrivate({ private: true }, ctx);
  const worker = await server.client({ kind: "worker", session }, ctx);
  const custom = await worker.get(WidgetEditing, {}, ctx);
  const party = { kind: "agent", session } as const;
  const prompt = async (code?: string) => {
    const done = fauxAssistantMessage("Done");
    chat.respond(code ? [fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }), done] : [done]);
    assert.equal((await chat.ask("Update the title", ctx)).status, "done");
    return chat.sections().get("pippi-chat")!;
  };
  await root.membership({ app, installed: true, policy: "auto" }, ctx);
  const delegated = await prompt(`return await tools.pippi__host__tools__custom({op:"read",widget:"${widget}"});`);
  assert.match(delegated, /pippi__host__tools__custom/);
  assert.match(chat.results().at(-1)!.text, /"html":"List"/);
  for (const policy of ["ask", "off"] as const) {
    await root.membership({ app, installed: true, policy }, ctx);
    await assert.rejects(custom.apply({ op: "read", widget }, ctx), { code: "forbidden" });
  }
  await place.setRole({ party, thing: widget, role: "editor" }, ctx);
  const direct = await prompt(`
    const widget = "${widget}";
    await tools.pi__html_widgets__widget__edit({widget, edits: [{old:"List", new:"Books"}]});
    return await tools.pi__html_widgets__widget__read({widget});`);
  assert.match(direct, /pi__html_widgets__widget__edit/);
  assert.doesNotMatch(direct, /__custom/);
  assert.match(chat.results().at(-1)!.text, /"html":"Books"/);
  await root.membership({ app, installed: true, policy: "auto" }, ctx);
  await place.unsetRole({ party, thing: widget }, ctx);
  await place.setRole({ party, role: "viewer" }, ctx);
  const viewer = await prompt();
  assert.match(viewer, /pi__html_widgets__widget__read/);
  assert.doesNotMatch(viewer, /__custom|__edit/);
  await assert.rejects(custom.apply({ op: "edit", widget, edits: [{ old: "Books", new: "Other" }] }, ctx), { code: "forbidden" });
  assert.deepEqual(chat.errors, []);
  assert.deepEqual(server.errors, []);
});

test("plugin chats distinguish personal changes from applying shared code", { timeout: 30000 }, async t => {
  const ctx = withAbortSignal(t.signal, BACKGROUND_CONTEXT);
  const server = await testServer({ plugins: [plugin, TEST_MODEL_PROVIDER] }, ctx);
  t.after(() => server.close(BACKGROUND_CONTEXT));
  const chat = await testHarness(server, { plugins: [plugin] }, ctx);
  t.after(() => chat.close(BACKGROUND_CONTEXT));
  const registry = await server.host.get(ChatRegistry, {}, ctx);
  await registry.bind({ app: "meal.plan.app", id: chat.session, creator: (await owner(server, ctx)).person }, ctx);
  chat.respond([fauxAssistantMessage("Done")]);
  await chat.ask("Change this app", ctx);
  const section = chat.sections().get("pippi-chat")!;
  assert.match(section, /meal\.plan\.app/);
  assert.match(section, /pi__control__plugins__apply/);
  assert.match(section, /Work on This device/);
  assert.doesNotMatch(section, /__custom/);
  assert.deepEqual(chat.errors, []);
});
