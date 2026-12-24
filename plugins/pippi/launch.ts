import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { HomeApp } from "@earendil-works/pi-roam/v1/home";
import type { ItemCall } from "@earendil-works/pi-roam/v1/web/transcript";

export { CodingApp, HomeApp };

export function launchable<T extends { id: string; listed: boolean }>(
  entries: Iterable<{ value: T }>, hub: string,
): T[] {
  return Array.from(entries, entry => entry.value).filter(app => app.listed && app.id !== hub);
}

export function launch(id: string, href: string, open: (url: string, name: string, features: string) => Pick<Window, "focus"> | null) {
  const view = open(href, `pip-${id}`, "popup,width=1100,height=780");
  view?.focus();
  return view !== null;
}

export function appReference(app: { id: string; listed: boolean }, title: string) {
  if (!app.listed) throw new Error("Only listed apps can be exported");
  return { kind: "pi-roam.app", version: 1, id: app.id, title } as const;
}

export interface Catalog {
  version: 1;
  person: string;
  sessions?: readonly { id: string; title: string }[];
  apps: readonly { id: string; title: string; href: string }[];
}

export function connectedCatalog(
  connected: boolean, me: { kind: "person"; person: string } | { kind: "agent" } | undefined,
  apps: Catalog["apps"], origin: string,
): Catalog | undefined {
  if (!connected || me?.kind !== "person") return;
  const destinations = apps.filter(({ href }) => {
    const url = new URL(href);
    return url.origin === origin && !url.username && !url.password;
  });
  return { version: 1, person: me.person, apps: destinations.map(({ id, title, href }) => ({ id, title, href })) };
}

export function sessionAccess(id: string, sessionKind: string, answer:
  | { kind: "loading" | "unavailable" | "failed" }
  | { kind: "ready"; placement: "workspace"; row: { kind: string; workspace: string; present: boolean } }
  | { kind: "ready"; placement: "here" | "above" | "hidden" | "people" | "group" }
) {
  if (answer.kind === "loading") return "loading";
  if (answer.kind !== "ready" || answer.placement !== "workspace") return "denied";
  const { row } = answer;
  return row.kind === sessionKind && row.workspace === id && row.present ? "ready" : "denied";
}

export type DeviceAction =
  | { op: "install" | "repair"; id: string; mask?: string; artwork?: string }
  | { op: "open"; id: string; href?: string }
  | { op: "remove" | "inspect"; id: string }
  | { op: "select"; session?: string }
  | { op: "list" };

export const hostProtocol = 1;

export function compatibleBroker<T extends { hostProtocol?: number; bind(client: null): void }>(broker: T | undefined) {
  if (broker?.hostProtocol === hostProtocol) return broker;
  broker?.bind(null);
  return undefined;
}

type DeviceCatalog = Catalog & Required<Pick<Catalog, "sessions">>;
type DeviceRequest = DeviceAction | { op: "sync"; hostProtocol: typeof hostProtocol; catalog: DeviceCatalog } | { op: "offline" };
export interface DeviceState {
  initial?: true;
  route?: string;
  version: 1;
  installed: readonly { id: string; name: string; bundleID: string }[];
  bindings: { active?: string };
}
interface Inspection {
  installed: boolean;
  bundleID: string;
  healthy: boolean;
}
export interface DeviceBridge {
  postMessage(request: DeviceRequest & { version: 1 }): Promise<DeviceState | Inspection | void>;
}

interface Snapshot {
  catalog?: DeviceCatalog;
  state?: DeviceState;
  inspection?: { id: string; healthy: boolean };
  busy?: DeviceRequest["op"];
  error?: string;
  errorId?: string;
}

export function suggestedApp(call: Pick<ItemCall, "status" | "subject" | "args">, catalog: Catalog) {
  if (call.status !== "done") return;
  const args = call.subject === undefined && call.args.kind === "object" ? call.args.value : call.subject;
  return catalog.apps.find(app => app.id === args?.app);
}

export interface Suggestion {
  person: string;
  session: string;
  app: Catalog["apps"][number];
}

export function localAction(snapshot: Snapshot, { person, session, app }: Suggestion, origin: string) {
  const { catalog, state } = snapshot;
  if (!state || catalog?.person !== person || !catalog.sessions.some(row => row.id === session)) return;
  const target = ownerOf(app.href, origin, catalog, state);
  if (!target || target.id !== app.id) return;
  return target.installed ? { op: "open", id: app.id, href: target.href } as const : { op: "install", id: app.id } as const;
}

type ShowChat = (active: string | undefined, mode: "initial" | "back") => void;
type AppAction = "install" | "open";
export interface InstallStore {
  subscribe(notify: () => void): () => void;
  snapshot(id: string): AppAction | "busy" | "unavailable";
  act(id: string, expected: AppAction): Promise<void>;
}

export function connectDevice(bridge: DeviceBridge, iconMask?: (id: string, title?: string) => string | null) {
  const changes = new EventTarget();
  let current: Snapshot = {};
  let lastCatalog: string | undefined;
  let queued: DeviceCatalog | undefined;
  let showChat: ShowChat | undefined;
  let connection = { acting: false };
  const promoted = new Set<(id: string) => void>();
  let installed: ((id: string) => Promise<void>) | undefined;
  function subscribe(notify: () => void) {
    const changed = () => notify();
    changes.addEventListener("change", changed);
    return () => changes.removeEventListener("change", changed);
  }
  async function synced() {
    while (current.busy === "sync") {
      await new Promise<void>(resolve => changes.addEventListener("change", () => resolve(), { once: true }));
    }
  }
  function publish(next: Snapshot) {
    current = next;
    changes.dispatchEvent(new Event("change"));
  }
  async function send(request: DeviceRequest, arrival?: string | true): Promise<void | "Cancelled" | "Device request rejected"> {
    if (request.op === "sync" || request.op === "offline") queued = undefined;
    const owner = connection;
    const pending: Snapshot = request.op === "offline" ? {} : request.op === "sync"
      ? { busy: request.op, catalog: request.catalog }
      : { catalog: current.catalog, state: current.state, busy: request.op };
    try {
      const mask = (request.op === "install" || request.op === "repair") && !request.mask && !request.artwork &&
        iconMask?.(request.id, request.op === "install" ? current.catalog?.apps.find(a => a.id === request.id)?.title : undefined);
      publish(pending);
      const reply = await bridge.postMessage({ version: 1, ...request, ...(mask && { mask }) });
      if (owner !== connection || request.op === "offline") return;
      if (current !== pending) {
        if (["install", "remove", "repair", "select"].includes(request.op)) {
          await synced();
          if (owner === connection && current.state && !current.busy) return send({ op: "list" });
        }
        return;
      }
      if (request.op === "inspect" && reply && "healthy" in reply) {
        publish({ catalog: pending.catalog, state: pending.state,
          inspection: { id: request.id, healthy: reply.installed && reply.healthy } });
        return;
      }
      if (!reply || !("version" in reply) || reply.version !== 1 || !Array.isArray(reply.installed) || !reply.bindings) {
        throw new Error("Invalid host response");
      }
      const { initial, route, ...state } = reply;
      if (request.op === "sync") {
        arrival = route ?? arrival ?? initial;
        if (queued) return send({ op: "sync", hostProtocol, catalog: queued }, arrival);
      }
      publish({ catalog: pending.catalog, state });
      if (typeof arrival === "string") window.dispatchEvent(new CustomEvent("pippi-route", { detail: arrival }));
      else if (arrival === true) showChat?.(state.bindings.active, "initial");
    } catch (error) {
      if (current === pending) {
        if (queued) return send({ op: "sync", hostProtocol, catalog: queued }, arrival);
        publish({ ...pending, busy: undefined, error: String(error),
          errorId: "id" in request ? request.id : undefined });
      }
      return (error instanceof Error ? error.message : error) === "Cancelled" ? "Cancelled" : "Device request rejected";
    }
  }
  function act(action: DeviceAction, destination?: string) {
    if (connection.acting || current.busy || !current.catalog) return;
    if (!current.state) {
      if (action.op === "list") return send({ op: "sync", hostProtocol, catalog: current.catalog });
      return;
    }
    if (action.op !== "install" && action.op !== "open") return send(action);
    if (action.op === "install" && current.state.installed.some(app => app.id === action.id)) return;
    const owner = connection;
    owner.acting = true;
    return send(action).then(async failure => {
      if (failure || action.op !== "install") return failure;
      if (connection !== owner || current.busy || !current.catalog?.apps.some(app => app.id === action.id) ||
          !current.state?.installed.some(app => app.id === action.id)) return "Device request rejected" as const;
      await installed?.(action.id);
      await synced();
      if (connection !== owner || !current.catalog?.apps.some(app => app.id === action.id)) return "Device request rejected" as const;
      const error = await send({ op: "open", id: action.id, ...(destination && { href: destination }) });
      if (!error && connection === owner) {
        for (const notify of [...promoted]) notify(action.id);
      }
      return error;
    }).finally(() => {
      if (owner !== connection) return;
      owner.acting = false;
      publish(current);
    });
  }
  function status(id: string): ReturnType<InstallStore["snapshot"]> {
    if (!current.catalog?.apps.some(app => app.id === id)) return "unavailable";
    if (connection.acting || current.busy) return "busy";
    if (!current.state) return "unavailable";
    return current.state.installed.some(app => app.id === id) ? "open" : "install";
  }
  const install: InstallStore = {
    subscribe,
    snapshot: status,
    async act(id, expected) {
      const op = status(id);
      if ((op !== "install" && op !== "open") || op !== expected) throw new Error("Unavailable");
      const failure = await act({ op, id });
      if (failure) throw new Error(failure);
    },
  };
  return {
    install, act, subscribe,
    onPromoted(handler: (id: string) => void) {
      promoted.add(handler);
      return () => { promoted.delete(handler); };
    },
    onInstalled(handler: (id: string) => Promise<void>) {
      installed = handler;
      return () => { installed = undefined; };
    },
    snapshot: () => current,
    chat() {
      if (current.state && !current.busy) showChat?.(current.state.bindings.active, "back");
    },
    sync(catalog?: DeviceCatalog, chat?: ShowChat) {
      showChat = chat;
      const key = JSON.stringify(catalog ?? null);
      if (key === lastCatalog) return;
      lastCatalog = key;
      if (catalog?.person !== current.catalog?.person) connection = { acting: false };
      else if (catalog && current.busy === "sync") {
        queued = catalog;
        return;
      }
      return send(catalog ? { op: "sync", hostProtocol, catalog } : { op: "offline" });
    },
  };
}

export function ownerOf(href: string, origin: string, catalog: Catalog, state: DeviceState) {
  const url = URL.parse(href);
  if (!url || url.origin !== origin || url.username || url.password || url.searchParams.has("view") ||
      !/^\/(?:$|at\/w\/|w\/|-\/)/.test(url.pathname)) return;
  const apps = url.searchParams.getAll("app");
  const id = apps[0];
  if (apps.length !== 1 || !id || !catalog.apps.some(app => app.id === id)) return;
  return { id, href: url.href, installed: state.installed.some(app => app.id === id) };
}
