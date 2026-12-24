import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import {
  appReference, compatibleBroker, connectedCatalog, connectDevice, type DeviceState, launch, launchable, localAction, ownerOf,
  sessionAccess, suggestedApp,
} from "../launch.ts";

test("a plugin only hands its client to a matching Host", () => {
  assert.equal(compatibleBroker(undefined), undefined);
  for (const advertisement of [{}, { hostProtocol: 2 }, { hostProtocol: 1 }]) {
    const calls: unknown[] = [];
    const broker = { ...advertisement, bind(client: unknown) { calls.push(client); } };
    compatibleBroker(broker)?.bind("client");
    assert.deepEqual(calls, [advertisement.hostProtocol === 1 ? "client" : null]);
  }
});

test("only listed peers appear in registry order", () => {
  const entries = ["notes", "pip", "hidden", "code"].map(id => ({ value: { id, listed: id !== "hidden" } }));
  assert.deepEqual(launchable(entries, "pip").map(app => app.id), ["notes", "code"]);
});

test("the window name follows the app, not its route", () => {
  const names: string[] = [];
  let focused = 0;
  const open = (_: string, name: string) => {
    names.push(name);
    return { focus: () => focused++ };
  };
  assert.ok(launch("notes", "/one", open));
  launch("notes", "/two", open);
  launch("code", "/one", open);
  assert.deepEqual(names, ["pip-notes", "pip-notes", "pip-code"]);
  assert.equal(focused, 3);
});

test("a blocked popup leaves the link available", () => {
  assert.equal(launch("notes", "/", () => null), false);
});

test("promotion exports the canonical app ID, not a route, origin or session", () => {
  const app = { id: "lab.planner.app", listed: true, focus: "private", href: "https://example.org" };
  const fixture = new URL("../../../contracts/planner.v1.json", import.meta.url);
  assert.deepEqual(appReference(app, "Meal Planning"), JSON.parse(readFileSync(fixture, "utf8")));
  assert.throws(() => appReference({ ...app, listed: false }, "Hidden"));
});

test("people on one Pi share registrations, not an installation list", () => {
  const origin = "https://pi.example.org";
  const app = { id: "notes", title: "Notes", href: origin + "/?app=notes" };
  const foreign = { ...app, href: "https://other.example.org/?app=notes" };
  for (const person of ["alice", "bob"]) {
    const me = { kind: "person", person } as const;
    assert.deepEqual(connectedCatalog(true, me, [app, foreign], origin), { version: 1, person, apps: [app] });
    assert.equal(connectedCatalog(false, me, [app], origin), undefined);
  }
  assert.equal(connectedCatalog(true, undefined, [app], origin), undefined);
  assert.equal(connectedCatalog(true, { kind: "agent" }, [app], origin), undefined);
});

test("only the requested, present session can become focus", () => {
  const row = { kind: "session", workspace: "selected", present: true };
  const check = (value: typeof row) => sessionAccess("selected", "session", { kind: "ready", placement: "workspace", row: value });
  assert.equal(check(row), "ready");
  assert.equal(check({ ...row, workspace: "another" }), "denied");
  assert.equal(check({ ...row, kind: "project" }), "denied");
  assert.equal(check({ ...row, present: false }), "denied");
  assert.equal(sessionAccess("selected", "session", { kind: "unavailable" }), "denied");
});

const catalog = {
  version: 1, person: "alice", apps: [{ id: "notes", title: "Notes", href: "https://pi.example.org/?app=notes" }],
  sessions: [{ id: "first", title: "First" }],
} as const;
const empty: DeviceState = { version: 1, installed: [], bindings: {} };
const installed: DeviceState = { ...empty, installed: [{ id: "notes", name: "Notes", bundleID: "pi.notes" }] };

const coding = { id: CodingApp, title: "Coding", href: `https://pi.example.org/?app=${CodingApp}` };
const active: DeviceState = { ...empty, bindings: { active: "first" } };

test("startup signals the initial route once, then Back to chat follows the new active session", async () => {
  const page = { ...catalog, apps: [coding], sessions: [...catalog.sessions, { id: "second", title: "Second" }] };
  const moves: unknown[] = [];
  let first = true;
  const device = connectDevice({ async postMessage(request) {
    if (request.op === "select") return { ...active, bindings: { active: request.session } };
    if (first) {
      first = false;
      return { ...active, initial: true };
    }
    return active;
  } });
  const chat = (id: string | undefined, mode: string) => moves.push({ mode, id });
  await device.sync(page, chat);
  await device.sync({ ...page, apps: [coding, ...catalog.apps] }, chat);
  await device.act({ op: "list" });
  await device.act({ op: "select", session: "second" });
  device.chat();
  assert.deepEqual(moves, [
    { mode: "initial", id: "first" },
    { mode: "back", id: "second" },
  ]);
});

test("a catalog update during startup keeps the launch but drops access to the old session", async () => {
  const initial = Promise.withResolvers<DeviceState>();
  const device = connectDevice({ async postMessage(request) {
    return request.op === "sync" && request.catalog.sessions.length ? initial.promise : active;
  } });
  const moves: unknown[] = [];
  const page = { ...catalog, apps: [coding], sessions: [...catalog.sessions] };
  const pending = device.sync(page, id => moves.push(page.sessions.find(s => s.id === id)));
  const changed: typeof page = { ...page, sessions: [] };
  void device.sync(changed, id => moves.push(changed.sessions.find(s => s.id === id)));
  initial.resolve({ ...active, initial: true });
  await pending;
  assert.deepEqual(moves, [undefined]);
  assert.deepEqual(device.snapshot().catalog, changed);
});

test("a pending app link wins over startup and is not replayed on catalog changes", async t => {
  const routes: unknown[] = [];
  const events = new EventTarget();
  events.addEventListener("pippi-route", event => routes.push((event as CustomEvent).detail));
  Object.defineProperty(globalThis, "window", { value: events, configurable: true });
  t.after(() => { Reflect.deleteProperty(globalThis, "window"); });
  const route = catalog.apps[0].href + "#board";
  const device = connectDevice({ async postMessage(request) {
    if (request.op === "sync" && request.catalog.sessions.length) return { ...active, initial: true, route };
    return active;
  } });
  const page = { ...catalog, apps: [coding, ...catalog.apps] };
  await device.sync(page, () => routes.push("chat"));
  await device.sync({ ...page, sessions: [] }, () => routes.push("chat"));
  assert.deepEqual(routes, [route]);
});

test("a page pushes each catalog change once and invalidates it on disconnect", async () => {
  const requests: unknown[] = [];
  const device = connectDevice({ async postMessage(request) { requests.push(request); return empty; } });
  const changed = { ...catalog, sessions: [] };
  await device.sync(catalog);
  await device.sync(structuredClone(catalog));
  await device.sync(changed);
  assert.deepEqual(device.snapshot().catalog?.sessions, []);
  await device.sync();
  await device.sync();
  await device.act({ op: "install", id: "notes" });
  assert.equal(device.snapshot().state, undefined);
  await device.sync(changed);
  assert.deepEqual(requests, [
    { version: 1, op: "sync", hostProtocol: 1, catalog }, { version: 1, op: "sync", hostProtocol: 1, catalog: changed },
    { version: 1, op: "offline" }, { version: 1, op: "sync", hostProtocol: 1, catalog: changed },
  ]);
});

test("a reply from a previous connection cannot restore another person's apps", async () => {
  const first = Promise.withResolvers<DeviceState>();
  const device = connectDevice({ async postMessage(request) {
    if (request.op === "sync" && request.catalog.person === "alice") return first.promise;
    return empty;
  } });
  const pending = device.sync(catalog);
  await device.sync();
  await device.sync({ ...catalog, person: "bob" });
  first.resolve(installed);
  await pending;
  assert.equal(device.snapshot().catalog?.person, "bob");
  assert.deepEqual(device.snapshot().state, empty);
});

test("proposal artwork supersedes a generic glyph and stays out of open requests", async () => {
  const requests: unknown[] = [];
  const device = connectDevice({ async postMessage(request) {
    requests.push(request);
    return request.op === "sync" ? empty : installed;
  } }, () => "type glyph");
  await device.sync(catalog);
  await device.act({ op: "install", id: "notes", artwork: "illustration" });
  await device.act({ op: "repair", id: "notes", artwork: "revision" });
  assert.deepEqual(requests.slice(1), [
    { version: 1, op: "install", id: "notes", artwork: "illustration" },
    { version: 1, op: "open", id: "notes" },
    { version: 1, op: "repair", id: "notes", artwork: "revision" },
  ]);
});

test("device confirmation controls installed state, bindings and inspection results", async () => {
  const requests: unknown[] = [];
  const confirmation = Promise.withResolvers<DeviceState>();
  const device = connectDevice({ async postMessage(request) {
    requests.push(request);
    switch (request.op) {
      case "install": return confirmation.promise;
      case "open": return installed;
      case "inspect": return { installed: true, healthy: false, bundleID: "pi.notes" };
      case "select": return { ...installed, bindings: { active: "first" } };
      case "remove": throw new Error("Cancelled");
      default: return empty;
    }
  } });
  await device.sync(catalog);
  const pending = device.act({ op: "install", id: "notes", mask: "alpha" });
  await device.act({ op: "install", id: "notes" });
  assert.deepEqual(device.snapshot().state, empty);
  confirmation.resolve(installed);
  await pending;
  assert.deepEqual(device.snapshot().state, installed);
  await device.act({ op: "inspect", id: "notes" });
  assert.deepEqual(device.snapshot().inspection, { id: "notes", healthy: false });
  await device.act({ op: "select", session: "first" });
  assert.equal(device.snapshot().state?.bindings.active, "first");
  await device.act({ op: "remove", id: "notes" });
  assert.match(device.snapshot().error ?? "", /Cancelled/);
  assert.deepEqual(device.snapshot().state?.installed, installed.installed);
  assert.deepEqual(requests.slice(1), [
    { version: 1, op: "install", id: "notes", mask: "alpha" }, { version: 1, op: "open", id: "notes" },
    { version: 1, op: "inspect", id: "notes" },
    { version: 1, op: "select", session: "first" }, { version: 1, op: "remove", id: "notes" },
  ]);
});

test("a session change during install preserves both the new catalog and the installation", async () => {
  const confirmation = Promise.withResolvers<DeviceState>();
  const device = connectDevice({ async postMessage(request) {
    if (request.op === "install") return confirmation.promise;
    return request.op === "list" || request.op === "open" ? installed : empty;
  } });
  await device.sync(catalog);
  const pending = device.act({ op: "install", id: "notes" });
  await device.sync({ ...catalog, sessions: [] });
  confirmation.resolve(installed);
  await pending;
  assert.deepEqual(device.snapshot().catalog?.sessions, []);
  assert.deepEqual(device.snapshot().state, installed);
});

test("app links preserve the destination and choose the installation for this device only", () => {
  const origin = "https://pi.example";
  const href = `${origin}/at/w/abc/-/meal/42?app=meal.plan#notes`;
  const catalog = connectedCatalog(true, { kind: "person", person: "a" }, [{ id: "meal.plan", title: "Meals", href }], origin)!;
  const state: DeviceState = { version: 1, bindings: {}, installed: [] };
  assert.deepEqual(ownerOf(href, origin, catalog, state), { id: "meal.plan", href, installed: false });
  const installed = [{ id: "meal.plan", name: "Meals", bundleID: "test.meals" }];
  assert.deepEqual(ownerOf(href, origin, catalog, { ...state, installed }), { id: "meal.plan", href, installed: true });
  for (const bad of ["/?app=missing.app", "/?app=meal.plan&app=x", "/?app=meal.plan&view=x", "/login?app=meal.plan"]) {
    assert.equal(ownerOf(origin + bad, origin, catalog, state), undefined);
  }
  assert.equal(ownerOf(href, "https://another.example", catalog, state), undefined);
});

const origin = "https://pi.example.org";
const meal = { id: "meal.plan.app", title: "Meal Plan", href: `${origin}/at/w/first?app=meal.plan.app` };
const suggestion = {
  status: "done", args: { kind: "object", value: { app: meal.id, href: "https://other.example.org" } },
} as const;
const meals = { ...catalog, apps: [meal] };
const proposal = { person: "alice", session: "first", app: meal };

test("app controls subscribe to this Mac's Install and Open without receiving device details", async () => {
  const requests: unknown[] = [];
  const confirmation = Promise.withResolvers<DeviceState>();
  let iconVisible = true;
  const ready = { ...empty, installed: [{ id: meal.id, name: meal.title, bundleID: "pip.meals" }] };
  const device = connectDevice({ async postMessage(request) {
    requests.push(request);
    if (request.op === "install") return confirmation.promise;
    return request.op === "open" || request.op === "list" ? ready : empty;
  } }, id => iconVisible && id === meal.id ? "calendar" : null);
  const { subscribe, snapshot, act } = device.install;
  assert.equal(snapshot(meal.id), "unavailable");
  await device.sync(meals);
  const updates: string[] = [];
  const stop = subscribe(() => {
    iconVisible = snapshot(meal.id) === "install";
    updates.push(snapshot(meal.id));
  });
  assert.equal(snapshot(meal.id), "install");
  assert.equal(snapshot("unknown"), "unavailable");
  await assert.rejects(act("unknown", "install"), /Unavailable/);
  await assert.rejects(act(meal.id, "open"), /Unavailable/);
  const pending = act(meal.id, "install");
  assert.equal(updates.at(-1), "busy");
  await device.sync({ ...meals, sessions: [] });
  assert.equal(snapshot(meal.id), "busy");
  await assert.rejects(act(meal.id, "install"), /Unavailable/);
  confirmation.resolve(ready);
  assert.equal(await pending, undefined);
  assert.equal(updates.at(-1), "open");
  stop();
  updates.length = 0;
  await assert.rejects(act(meal.id, "install"), /Unavailable/);
  assert.equal(await act(meal.id, "open"), undefined);
  await device.sync();
  assert.equal(snapshot(meal.id), "unavailable");
  await assert.rejects(act(meal.id, "open"), /Unavailable/);
  assert.deepEqual(updates, []);
  assert.deepEqual(requests, [
    { version: 1, op: "sync", hostProtocol: 1, catalog: meals }, { version: 1, op: "install", id: meal.id, mask: "calendar" },
    { version: 1, op: "sync", hostProtocol: 1, catalog: { ...meals, sessions: [] } }, { version: 1, op: "list" },
    { version: 1, op: "open", id: meal.id }, { version: 1, op: "open", id: meal.id }, { version: 1, op: "offline" },
  ]);
});

test("app controls report a decline or rejection without forwarding native errors and allow a retry", async () => {
  const device = connectDevice({ async postMessage(request) {
    if (request.op === "install") throw new Error("Cancelled");
    if (request.op === "open") throw new Error("private native details");
    return request.op === "list" ? installed : empty;
  } });
  await device.sync(catalog);
  const { act, snapshot } = device.install;
  await assert.rejects(act("notes", "install"), { message: "Cancelled" });
  assert.equal(snapshot("notes"), "install");
  await device.act({ op: "list" });
  await assert.rejects(act("notes", "open"), { message: "Device request rejected" });
  assert.equal(snapshot("notes"), "open");
});

test("the browser gets the listed, session-focused link, never a destination from the agent", () => {
  assert.deepEqual(suggestedApp(suggestion, meals), meal);
  assert.deepEqual(suggestedApp({ ...suggestion, subject: { app: meal.id }, args: { kind: "cut", text: "" } }, meals), meal);
  assert.equal(suggestedApp({ ...suggestion, subject: null }, meals), undefined);
  assert.equal(suggestedApp({ ...suggestion, subject: { app: "unknown" } }, meals), undefined);
  assert.equal(suggestedApp({ ...suggestion, status: "error" }, meals), undefined);
  assert.equal(suggestedApp(suggestion, catalog), undefined);
});

test("a suggestion needs a matching connected person, session and app on this device", async () => {
  const device = connectDevice({ async postMessage() { return empty; } });
  const offer = () => localAction(device.snapshot(), proposal, origin);
  assert.equal(offer(), undefined);
  await device.sync(meals);
  assert.deepEqual(offer(), { op: "install", id: meal.id });
  assert.equal(localAction(device.snapshot(), { ...proposal, person: "bob" }, origin), undefined);
  assert.equal(localAction(device.snapshot(), proposal, "https://other.example.org"), undefined);
  await device.sync({ ...meals, sessions: [] });
  assert.equal(offer(), undefined);
  await device.sync(catalog);
  assert.equal(offer(), undefined);
  await device.sync();
  assert.equal(offer(), undefined);
});

test("only the chosen client requests confirmation, then offers Open without installing twice", async () => {
  const requests: { op: string }[] = [];
  const confirmation = Promise.withResolvers<DeviceState>();
  const ready = { ...empty, installed: [{ id: meal.id, name: meal.title, bundleID: "pip.meals" }] };
  const device = connectDevice({ async postMessage(request) {
    requests.push(request);
    if (request.op === "install") return confirmation.promise;
    return request.op === "sync" ? empty : ready;
  } });
  const otherCalls: unknown[] = [];
  const other = connectDevice({ async postMessage(request) { otherCalls.push(request); return empty; } });
  await device.sync(meals);
  await other.sync(meals);
  const offer = () => localAction(device.snapshot(), proposal, origin);
  const install = offer();
  assert.ok(install);
  assert.deepEqual(localAction(other.snapshot(), proposal, origin), install);
  assert.deepEqual(requests, [{ version: 1, op: "sync", hostProtocol: 1, catalog: meals }]);
  const pending = device.act(install, meal.href);
  await device.act(install);
  await device.sync({ ...meals, sessions: [{ id: "first", title: "Renamed" }] });
  await device.act(install);
  assert.deepEqual(device.snapshot().state, empty);
  confirmation.resolve(ready);
  await pending;
  await device.act(install);
  const open = offer();
  assert.ok(open);
  await device.act(open);
  assert.deepEqual(requests.filter(request => request.op !== "sync"), [
    { version: 1, op: "install", id: meal.id }, { version: 1, op: "list" },
    { version: 1, op: "open", id: meal.id, href: meal.href },
    { version: 1, op: "open", id: meal.id, href: meal.href },
  ]);
  assert.deepEqual(localAction(other.snapshot(), proposal, origin), install);
  assert.deepEqual(otherCalls, [{ version: 1, op: "sync", hostProtocol: 1, catalog: meals }]);
});

test("declining a suggestion leaves it available for a fresh choice", async () => {
  const device = connectDevice({ async postMessage(request) {
    if (request.op === "install") throw new Error("Cancelled");
    return empty;
  } });
  await device.sync(meals);
  await device.act({ op: "install", id: meal.id });
  assert.match(device.snapshot().error ?? "", /Cancelled/);
  assert.deepEqual(localAction(device.snapshot(), proposal, origin), { op: "install", id: meal.id });
});

test("install opens once when confirmation returns before an overlapping catalog refresh", async () => {
  const refresh = Promise.withResolvers<DeviceState>();
  const calls: string[] = [];
  const device = connectDevice({ async postMessage({ op }) {
    calls.push(op);
    if (op === "sync") return calls.length === 1 ? empty : refresh.promise;
    return installed;
  } });
  await device.sync(catalog);
  const action = device.install.act("notes", "install");
  const syncing = device.sync({ ...catalog, sessions: [] });
  await new Promise(resolve => setTimeout(resolve, 0));
  refresh.resolve(empty);
  await Promise.all([action, syncing]);
  assert.deepEqual(calls, ["sync", "install", "sync", "list", "open"]);
});

test("dismiss the embedded view only after installation and successful native open", async () => {
  for (const fail of ["install", "open", undefined]) {
    const events: string[] = [];
    const device = connectDevice({ async postMessage(request) {
      events.push(request.op);
      if (request.op === fail) throw new Error("Cancelled");
      return request.op === "sync" ? empty : installed;
    } });
    await device.sync(catalog);
    device.onPromoted(id => events.push(`dismiss ${id}`));
    await device.act({ op: "install", id: "notes" });
    assert.deepEqual(events, ["sync", "install", ...(fail === "install" ? [] : ["open"]), ...(fail ? [] : ["dismiss notes"])]);
  }
});

test("signing back in as the same person cannot resume an earlier installation", async () => {
  for (const pending of ["install", "register", "open"]) {
    const events: string[] = [];
    const paused = Promise.withResolvers<void>();
    const resume = Promise.withResolvers<void>();
    async function step(name: string) {
      events.push(name);
      if (name === pending) {
        paused.resolve();
        await resume.promise;
      }
    }
    let state = empty;
    const device = connectDevice({ async postMessage(request) {
      if (request.op === "install" || request.op === "open") await step(request.op);
      return request.op === "install" ? installed : state;
    } });
    device.onInstalled(() => step("register"));
    device.onPromoted(() => events.push("dismiss"));
    await device.sync(catalog);
    const install = device.act({ op: "install", id: "notes" });
    await paused.promise;
    await device.sync();
    state = installed;
    await device.sync(catalog);
    const before = [...events];
    resume.resolve();
    await install;
    assert.deepEqual(events, before);
    assert.equal(device.install.snapshot("notes"), "open");
  }
});
