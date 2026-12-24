import assert from "node:assert/strict";
import { copyFile, mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import test from "node:test";
import {
  BACKGROUND_CONTEXT, type Context, idOf, PI_WORKSPACE, ThingsList, until, withAbortSignal, withTicks,
} from "@earendil-works/pi-roam/v1";
import { toolSwitches } from "@earendil-works/pi-roam/v1/harness";
import { makeThing, Things } from "@earendil-works/pi-roam/v1/server";
import { builtInPlugin, owner, TEST_MODEL_PROVIDER, type TestHarness, testHarness, testServer } from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { pippiHost, PipApp, PipTools, propose as tool, proposeWidget as widgetTool } from "../plugin.ts";

const root = resolve(import.meta.dirname, "..");
const app = "meal.plan.app";

async function run(session: TestHarness, code: string, ctx: Context) {
  session.respond([
    fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
    fauxAssistantMessage("Done"),
  ]);
  assert.equal((await session.ask("Suggest an app", ctx)).status, "done");
  const answer = session.results().at(-1);
  assert.ok(answer);
  return answer;
}

test("a Pi agent proposes only an app ID in its conversation while allowed", { timeout: 45_000 }, async t => {
  const ctx = withAbortSignal(t.signal, BACKGROUND_CONTEXT);
  const plugins = [root];
  const server = await testServer({ plugins: [...plugins, TEST_MODEL_PROVIDER] }, ctx);
  t.after(() => server.close(BACKGROUND_CONTEXT));
  const session = await testHarness(server, { plugins }, ctx);
  try {
    const suggest = (args: object) => run(session, `return await tools.${tool}(${JSON.stringify(args)})`, ctx);

    const answer = await suggest({ app });
    assert.equal(answer.isError, false);
    assert.match(answer.text, /\{"proposed":"meal\.plan\.app"\}$/);
    const conversation = await (await session.harness(ctx)).durable.root(ctx);
    const result = (await conversation.context(ctx)).messages.find(message => message.role === "toolResult");
    assert.partialDeepStrictEqual(result?.details, { calls: [{ name: tool, status: "ok", subject: { app } }] });

    for (const args of [{ app: "https://invalid.example" }, { app: PipApp }, { app, op: "install" }, { app, session: "other" }]) {
      assert.equal((await suggest(args)).isError, true);
    }
    const by = await owner(server, ctx);
    const { thing } = await server.host.root(async call => makeThing(await call.get(Things, {}), PipTools, {
      workspace: session.workspace, name: "Pip", input: { disabled: ["propose"] }, by: { kind: "person", person: by.person },
    }, call), ctx);
    await session.held(thing, () => true, ctx);
    assert.equal((await suggest({ app })).isError, true);
    assert.deepEqual(session.errors, []);
  } finally {
    await session.close(BACKGROUND_CONTEXT);
  }
  assert.deepEqual(server.errors, []);
});

test("a fresh session can preview and propose its widget, but not another session's", { timeout: 45_000 }, async t => {
  const ctx = withAbortSignal(t.signal, BACKGROUND_CONTEXT);
  const server = await testServer({ plugins: [root, TEST_MODEL_PROVIDER] }, ctx);
  t.after(() => server.close(BACKGROUND_CONTEXT));
  const plugins = [root, builtInPlugin("html-widgets"), builtInPlugin("mentions")];
  const session = await testHarness(server, { plugins }, ctx);
  try {
    const made = await run(session, `
      const { widget } = await tools.pi__html_widgets__widget__make({ name: "List", html: "<h1>List</h1>" });
      await tools.pi__things__workspace__open({ thing: widget });
      return { widget };
    `, ctx);
    assert.equal(made.isError, false, made.text);
    const widget = made.text.match(/"widget":"([0-9a-f-]+)"/)?.[1];
    assert.ok(widget);
    const suggest = (args: object) => `return await tools.${widgetTool}(${JSON.stringify(args)})`;
    const art = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><path d="M1 8l4 4L15 2" stroke="green"/>';
    const icon = art.padEnd(894) + "</svg>";
    const proposal = suggest({ widget, icon });
    const answer = await run(session, proposal, ctx);
    assert.equal(answer.isError, false, answer.text);
    assert.ok(answer.text.endsWith(JSON.stringify({ widget })));
    const conversation = await (await session.harness(ctx)).durable.root(ctx);
    const result = (await conversation.context(ctx)).messages.findLast(message => message.role === "toolResult");
    assert.partialDeepStrictEqual(result?.details, { calls: [{ name: widgetTool, status: "ok", subject: { widget, icon } }] });
    for (const invalid of ["https://example.org/icon.svg", icon + " ", `<svg>${"\n".repeat(500)}</svg>`]) {
      assert.equal((await run(session, suggest({ widget, icon: invalid }), ctx)).isError, true);
    }

    const other = await testHarness(server, { plugins }, ctx);
    try {
      assert.equal((await run(other, proposal, ctx)).isError, true);
      assert.deepEqual(other.errors, []);
    } finally {
      await other.close(BACKGROUND_CONTEXT);
    }
    const by = await owner(server, ctx);
    const workspace = session.workspace;
    const { thing } = await server.host.root(async call => makeThing(await call.get(Things, {}), PipTools, {
      workspace, name: "Pip", input: { disabled: [] }, by: { kind: "person", person: by.person },
    }, call), ctx);
    await session.held(thing, () => true, ctx);
    for (const args of [{ widget: thing }, { widget: "<script>" }, { widget: "A" + widget.slice(1) }, { widget, html: "<h1>" }]) {
      assert.equal((await run(session, suggest(args), ctx)).isError, true);
    }
    const edited = await run(session, `
      const widget = ${JSON.stringify(widget)};
      await tools.pi__html_widgets__widget__edit({ widget, edits: [{ old: "List", new: "Groceries" }] });
      return await tools.${widgetTool}({ widget });
    `, ctx);
    assert.equal(edited.isError, false, edited.text);
    assert.ok(edited.text.endsWith(JSON.stringify({ widget })));
    const client = await server.client(by, ctx);
    const settings = withTicks(await client.get(PipTools.contract, { workspace, thing }, ctx), "edit");
    assert.ok(settings);
    await settings.switchTool({ tool: "widget", on: false }, ctx);
    assert.equal((await run(session, proposal, ctx)).isError, true);
    assert.deepEqual(session.errors, []);
  } finally {
    await session.close(BACKGROUND_CONTEXT);
  }
  assert.deepEqual(server.errors, []);
});

test("a place that turned off proposals keeps both tools off after upgrade", { timeout: 45_000 }, async t => {
  const ctx = withAbortSignal(t.signal, BACKGROUND_CONTEXT);
  let server = await testServer({}, ctx);
  t.after(() => server.close(BACKGROUND_CONTEXT));
  const folder = resolve(server.userRoot, "pippi");
  await mkdir(folder);
  await copyFile(resolve(root, "plugin.json"), resolve(folder, "plugin.json"));
  await writeFile(resolve(folder, "server.ts"), `
    import { defineFacet, plugin } from "@earendil-works/pi-roam/v1";
    import { switchesValue, toolSwitches } from "@earendil-works/pi-roam/v1/harness";
    import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
    const pippiHost = plugin("pippi.host");
    const switches = ["propose"];
    const kind = pippiHost.thing("tools", toolSwitches(switches, "Pip"));
    const settings = pippiHost.thingValue(kind, "switches", switchesValue(switches));
    export default defineFacet(host => serveToolSwitches(host, kind, switches, settings));
  `);
  server = await server.restart(ctx);
  assert.deepEqual(server.errors, []);
  const legacy = pippiHost.thing("tools", toolSwitches(["propose"], "Pip"));
  const client = await server.client(await owner(server, ctx), ctx);
  const workspace = PI_WORKSPACE;
  const things = await client.get(ThingsList, { workspace, kind: legacy.name, from: "here" }, ctx);
  const { rows } = await until(things.list, list => list.rows.length > 0, ctx);
  const thing = idOf(legacy, rows[0]);
  assert.ok(thing);
  const old = withTicks(await client.get(legacy.contract, { workspace, thing }, ctx), "edit");
  assert.ok(old);
  await old.switchTool({ tool: "propose", on: false }, ctx);
  assert.deepEqual(server.errors, []);

  for (const file of ["plugin.ts", "server.ts", "access.ts", "chat-access.ts", "chat-server.ts", "chat.ts"]) await copyFile(resolve(root, file), resolve(folder, file));
  server = await server.restart(ctx);
  assert.deepEqual(server.errors, []);
  const updated = await server.client(await owner(server, ctx), ctx);
  const current = withTicks(await updated.get(PipTools.contract, { workspace, thing }, ctx), "edit");
  assert.ok(current);
  assert.deepEqual(current.disabled.value, ["propose", "widget", "custom"]);
  assert.deepEqual(await current.switchTool({ tool: "widget", on: true }, ctx), ["propose", "custom"]);
  assert.deepEqual(server.errors, []);
});
