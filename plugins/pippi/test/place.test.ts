import assert from "node:assert/strict";
import { realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import test from "node:test";
import {
  BACKGROUND_CONTEXT, idOf, PI_WORKSPACE, sessionOf, ThingsList, until, withAbortSignal, withTicks, Workspace,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { owner, person, testServer, within } from "@earendil-works/pi-roam/v1/testing";
import { Chat, ChatContext } from "../chat.ts";

const plugins = [resolve(import.meta.dirname, "..")];
const app = "meal.plan.app";

test("project chats inherit the project folder and stay private and app-bound", { timeout: 30_000 }, async t => {
  const ctx = withAbortSignal(t.signal, BACKGROUND_CONTEXT);
  const server = await testServer({ plugins }, ctx);
  t.after(() => server.close(BACKGROUND_CONTEXT));
  const client = await server.client(await owner(server, ctx), ctx);
  const pi = withTicks(await client.get(Workspace, { workspace: PI_WORKSPACE }, ctx), "make");
  assert.ok(pi);
  const folder = realpathSync(tmpdir());
  const { workspace: project } = await pi.makeWorkspace({ kind: Project.name, name: "Kitchen", input: { folder } }, ctx);
  const chat = await client.get(Chat, { app }, ctx);
  const choices = await until(chat.projects, rows => rows.length > 0, within("project choices", ctx));
  assert.deepEqual(choices, [{ id: project, name: "Kitchen" }]);
  const { id } = await chat.create({ project }, ctx);
  const session = await client.get(Workspace, { workspace: id }, ctx);
  assert.equal(session.info.value.parent, project);
  assert.ok(session.info.value.present && session.info.value.private);
  async function agentLocation(reader: typeof client, session: typeof id) {
    const things = await reader.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "here" }, ctx);
    const list = await until(things.list, list => list.rows.length > 0, within("session agent", ctx));
    const thing = idOf(AgentKind, list.rows[0]);
    assert.ok(thing);
    const agent = await reader.get(AgentKind.contract, { workspace: session, thing }, ctx);
    return agent.location.value;
  }
  async function ordinaryLocation(reader: typeof client) {
    const workspace = withTicks(await reader.get(Workspace, { workspace: project }, ctx), "make");
    assert.ok(workspace);
    const result = await workspace.makeWorkspace({ kind: SessionWorkspace.name, name: "Ordinary", input: { shared: false } }, ctx);
    return agentLocation(reader, sessionOf(result.workspace));
  }
  const location = await agentLocation(client, id);
  assert.deepEqual(location, await ordinaryLocation(client));
  assert.ok(location);
  assert.equal(location.folder, folder);
  const worker = await server.client({ kind: "worker", session: id }, ctx);
  assert.equal((await worker.get(ChatContext, {}, ctx)).origin.value, app);
  await until(chat.sessions, rows => rows.some(row => row.id === id && row.origin === app), within("app history", ctx));
  const plain = await chat.create({}, ctx);
  assert.equal((await client.get(Workspace, { workspace: plain.id }, ctx)).info.value.parent, pi.info.value.workspace);
  await assert.rejects(chat.create({ project: id }, ctx), { code: "forbidden" });
  const root = await client.get(Chat, { app: "" }, ctx);
  await assert.rejects(root.create({ project, main: "Pip" }, ctx), { code: "invalid" });

  const guest = await person(server, { name: "Guest", in: [project], role: "editor" }, ctx);
  const peer = await server.client(guest, ctx);
  const shared = await peer.get(Chat, { app }, ctx);
  await until(shared.projects, rows => rows.some(row => row.id === project), within("shared project", ctx));
  const place = withTicks(await client.get(Workspace, { workspace: project }, ctx), "share");
  assert.ok(place);
  const party = { kind: "person", person: guest.person } as const;
  await place.setRole({ party, thing: location.machine, role: "none" }, ctx);
  const limited = await shared.create({ project }, ctx);
  const denied = await ordinaryLocation(peer);
  assert.equal(denied, null);
  assert.equal(await agentLocation(peer, limited.id), denied);
  await place.setRole({ party, role: "viewer" }, ctx);
  await until(shared.projects, rows => !rows.length, within("revoked creation", ctx));
  await assert.rejects(shared.create({ project }, ctx), { code: "forbidden" });
  assert.deepEqual(server.errors, []);
});
