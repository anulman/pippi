import * as sdk from "@earendil-works/pi-roam/v1";
import * as widgets from "@earendil-works/pi-roam/v1/html-widgets";
import { type ComponentType, type ReactNode, forwardRef, type SVGProps, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import * as sessionSDK from "@earendil-works/pi-roam/v1/sessions";
import * as providers from "@earendil-works/pi-roam/v1/providers";
import { Mentions } from "@earendil-works/pi-roam/v1/mentions";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
  Apps, Components, componentOf, plugin, slotOf, usePageSlot, useHost, appView, type AppProps, CheckRow, CodeIcon, homePath, navigate, pageHold, PageConnection, redirect, useMe, useLinkHref, useLinks,
  HostedView, Menu, useAction, useHeld, useWorkspace, usePageView, useTargetNames, useThings, useLocate, useMessages, useMessageText, useRegistry, useRolePlaces,
} from "@earendil-works/pi-roam/v1/web";
import { firstOffered, useSessionModels } from "@earendil-works/pi-roam/v1/web/providers";
import { CodingRailRows, CodingRailSections, type RailModel, type RailRow, RailRowView, useSessionTabs } from "@earendil-works/pi-roam/v1/web/coding";
import { switchesPage } from "@earendil-works/pi-roam/v1/web/harness";
import { composerPart, type ItemCall, toolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import {
  appReference, type Catalog, CodingApp, HomeApp, connectedCatalog, connectDevice, type DeviceBridge, launch, launchable,
  compatibleBroker, hostProtocol, type InstallStore, localAction, ownerOf, sessionAccess, suggestedApp, type Suggestion,
} from "./launch.ts";
import { pippiHost, PipApp, PipTools, propose, proposeWidget, switches } from "./plugin.ts";

import { NewChat } from "./place.tsx";
import { AppScopes, serveAppScopes, discoverApps } from "./discovery.ts";
import styles from "./chat.module.css";
import { Chat as ChatService, type Assistant, type ChatPolicy, widgetApp, widgetID, widgetPrefix } from "./chat.ts";


const { arr, str, defineFacet, PI_WORKSPACE, Translations } = sdk;
const { WidgetKind, WidgetView } = widgets;

declare global {
  interface Window {
    pippiBroker?: {
      readonly hostProtocol?: number;
      artwork?(image: HTMLImageElement | null): string | undefined;
      bind(...args: [null] | [ReturnType<typeof useHost<sdk.PiRoamPrincipal>>, string, typeof sdk, typeof widgets,
        typeof sessionSDK, typeof ChatService, ReturnType<typeof discoverApps>, typeof chatSDK, typeof hostProtocol]): void;
    };
    readonly pippiHost?: { name: string; assistant: Assistant; featuredApp?: string };
    pippiInstall?: InstallStore;
    pippi?: {
      catalog: Catalog;
      iconMask(id: string): string | null;
      listSessions(): void;
      focus(id: string): void;
      resolve(id: string): string | null | undefined;
      session?: { id: string; access: "ready" | "loading" | "denied" };
    };
  }
}

const InstallControl = plugin(pippiHost.name).component<{
  id: string;
  children(action: "install" | "open", button: (content: ReactNode, className?: string) => ReactNode, failed: boolean): ReactNode;
}>("install-control");

const Last = plugin(pippiHost.name).pageSlot("last-chat", { initial: "", stored: { version: 1, schema: str() } });
const chatSDK = {
  providers, SessionModels: providers.SessionModels, Mentions,
  last: (client: ReturnType<typeof useHost<sdk.PiRoamPrincipal>>, app: string) => slotOf(client, Last, app),
};
const product = globalThis.window?.pippiHost?.name ?? "Pippi";
const messages = pippiHost.messages({
  en: { title: product, other: "Other chats", project: "New chat in project", create: "New chat", settings: "Settings", more: "More", removeHere: "Remove from this Mac", policy: "Chat access on this Pi", automatic: `Automatic in ${product} and this app`,
    ask: "Ask first", off: "No automatic access or requests", detached: "Not installed on this Pi", exportApp: "Export for native installation", launch: "Open in a window", empty: "No other apps are listed.",
    install: "Install", open: "Open", repair: "Repair", remove: "Remove", inspect: "Inspect", refresh: "Refresh",
    chat: "Back to chat", library: "Apps on this Mac", active: "Active session", none: "No session",
    unavailable: "Unavailable", waiting: "Waiting for Pi…", working: "Updating…",
    useIcon: "Update icon", incompatible: `Incompatible Pippi Host. Install ${product} and the Pippi plugin from the same release, then reconnect.`,
    healthy: "Installation verified", damaged: "Installation needs repair",
    custom: "Edit installed widget apps", widget: "Suggest a widget", preview: "Preview", installed: "Installed",
    propose: "Suggest an app", proposed: "Suggested an app", installHere: "Install on this Mac", openHere: "Open on this Mac",
    browser: "Open in browser", toolsNote: "Agents can suggest apps. You decide whether to install or open them.",
    hidden: `Agents here and below cannot suggest apps through ${product}.`,
  },
  de: { title: product, other: "Weitere Chats", project: "Neuer Chat im Projekt", create: "Neuer Chat", settings: "Einstellungen", more: "Mehr", removeHere: "Von diesem Mac entfernen", policy: "Chat-Zugriff auf diesem Pi", automatic: `Automatisch in ${product} und dieser App`,
    ask: "Zuerst fragen", off: "Kein automatischer Zugriff oder Anfragen", detached: "Auf diesem Pi nicht installiert", exportApp: "Für native Installation exportieren", launch: "In einem Fenster öffnen", empty: "Keine weiteren Apps gelistet.",
    install: "Installieren", open: "Öffnen", repair: "Reparieren", remove: "Entfernen", inspect: "Prüfen", refresh: "Aktualisieren",
    chat: "Zurück zum Chat", library: "Apps auf diesem Mac", active: "Aktive Sitzung", none: "Keine Sitzung",
    unavailable: "Nicht verfügbar", waiting: "Warten auf Pi…", working: "Aktualisiere…",
    useIcon: "Symbol ändern", incompatible: `Pippi Host ist nicht kompatibel. Installiere ${product} und das Pippi-Plugin aus derselben Version und verbinde dich erneut.`,
    healthy: "Installation geprüft", damaged: "Installation muss repariert werden",
    custom: "Installierte Widget-Apps bearbeiten", widget: "Widget vorschlagen", preview: "Vorschau", installed: "Installiert",
    propose: "App vorschlagen", proposed: "App vorgeschlagen", installHere: "Auf diesem Mac installieren", openHere: "Auf diesem Mac öffnen",
    browser: "Im Browser öffnen", toolsNote: "Agenten können Apps vorschlagen. Du entscheidest, ob du sie installierst oder öffnest.",
    hidden: `Agenten hier und darunter können keine Apps über ${product} vorschlagen.`,
  },
});

function iconMask(id: string, title?: string) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  if (widgetID(id)) {
    if (!title?.trim()) return null;
    ctx.font = "bold 176px system-ui";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText([...title.trim()][0]!.toUpperCase(), 128, 128, 208);
  } else {
    const svg = document.querySelector<SVGSVGElement>(`[data-pippi-icon="${CSS.escape(id)}"] svg`);
    const box = svg?.viewBox.baseVal;
    if (!svg || !box?.width || !box.height) return null;
    const scale = 256 / Math.max(box.width, box.height);
    ctx.translate(128, 128);
    ctx.scale(scale, scale);
    ctx.translate(-box.x - box.width / 2, -box.y - box.height / 2);
    for (const path of svg.querySelectorAll(":scope > path")) ctx.fill(new Path2D(path.getAttribute("d") ?? ""));
  }
  const pixels = ctx.getImageData(0, 0, 256, 256).data;
  let alpha = "";
  for (let i = 3; i < pixels.length; i += 4) alpha += String.fromCharCode(pixels[i]!);
  return /[^\0]/.test(alpha) ? btoa(alpha) : null;
}

type Device = ReturnType<typeof connectDevice>;

function useSessions() {
  const places = useRolePlaces(PI_WORKSPACE, {});
  return places.kind === "ready" ? places.rows
    .filter(row => row.kind === SessionWorkspace.name)
    .map(row => ({ id: row.workspace, title: row.name })) : undefined;
}

function useApps(destination?: AppProps["focus"]) {
  const registry = useRegistry(Apps);
  const links = useLinks();
  const based = useLinkHref();
  const text = useMessageText();
  const connected = useRegistry(PageConnection) === "connected";
  const me = useMe();
  const apps = launchable(registry?.byId.values() ?? [], PipApp).map(app => {
    const href = destination ? links.href(destination, { kind: "app", app: app.id }) : based(homePath([], app.id));
    return { ...app, title: text(app.title), href: new URL(href, location.href).href };
  });
  const catalog = registry && connectedCatalog(connected, me, apps, location.origin);
  return { apps, catalog, registry, links };
}

function useAppDirectory(device: Device, apps: ReturnType<typeof useApps>["apps"], enabled = true) {
  const chat = useHeld(ChatService, enabled ? { app: "" } : undefined, ["canManage", "sessions", "members"]);
  const service = chat.kind === "ready" ? chat.held : undefined;
  const rows = service?.data.sessions.filter(row => !row.archived) ?? [];
  const members = [...service?.data.members ?? [], ...rows.flatMap(row => row.origin || [])];
  const page = usePageView();
  const target = page.kind === "target" || page.kind === "app" ? page.target : undefined;
  const listed = useThings(target?.workspace ?? PI_WORKSPACE, { kind: WidgetKind, from: "here" });
  const snapshot = useSyncExternalStore(device.subscribe, device.snapshot);
  const { state } = snapshot;
  const [installed, setInstalled] = useState<sdk.ThingId[]>([]);
  useLayoutEffect(() => {
    if (state) setInstalled(state.installed.flatMap(app => widgetID(app.id) ?? []));
  }, [state]);
  const ids = new Set([...installed, ...members.flatMap(id => widgetID(id) ?? [])]);
  if (listed.kind === "ready") for (const row of listed.rows) if (row.letIn) ids.add(row.thing);
  const { things } = useTargetNames({ things: [...ids] });
  const based = useLinkHref();
  const global = useThings(PI_WORKSPACE, { from: "here" });
  const owners = new Map<string, string>();
  if (global.kind === "ready") for (const row of global.rows) {
    if (!row.fixed || !row.letIn || row.hidden) continue;
    const id = row.kind.slice(0, row.kind.lastIndexOf(".")) + ".app";
    if (apps.some(app => app.id === id)) owners.set(row.thing, id);
  }
  const widgetApps = [];
  for (const row of things.values()) {
    if (row.kind !== WidgetKind.name || !ids.has(row.thing)) continue;
    const id = widgetApp(row.thing);
    owners.set(row.thing, id);
    widgetApps.push({ id, title: row.name, href: new URL(based(homePath([], id)), location.href).href });
  }
  return { service, rows, members, snapshot, page, target, widgetApps, owners };
}

function WidgetApp({ thing }: { thing: sdk.ThingId }) {
  const { t } = useMessages(messages);
  const { things, loading } = useTargetNames({ things: [thing] });
  const row = things.get(thing);
  const [piece, setPiece] = useState<readonly string[]>([]);
  if (row?.kind !== WidgetKind.name) return <p>{t(loading ? "waiting" : "unavailable")}</p>;
  return <div style={{ display: "flex", flex: 1, height: "100%", minHeight: 0 }} data-pippi-widget={thing}>
    <HostedView target={{ kind: "thing", workspace: row.workspace, thing }} view={WidgetView} piece={piece} onPiece={setPiece} />
  </div>;
}

function PromotedTab({ device }: { device: Device }) {
  const tabs = useSessionTabs();
  useLayoutEffect(() => device.onPromoted(id => {
    const thing = widgetID(id);
    const view = thing && tabs?.views.find(tab => tab.pane === `thing:${thing}`);
    if (view?.closable) tabs?.close([view.pane]);
  }), [device, tabs]);
  return null;
}

function plainClick(e: MouseEvent) {
  return e.isTrusted && !e.defaultPrevented && !e.button && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;
}

function IncompatibleHost({ device }: { device: Device }) {
  const { t } = useMessages(messages);
  useLayoutEffect(() => { void device.sync(); }, [device]);
  return <div role="alert" style={{ position: "fixed", inset: "0 0 auto", zIndex: 1000, padding: 16, background: "Canvas", color: "CanvasText" }}>
    {t("incompatible")}
  </div>;
}

function DeviceHold({ device, broker }: { device: Device; broker: NonNullable<Window["pippiBroker"]> }) {
  const { apps, catalog, links, registry } = useApps();
  const scopes = useRegistry(AppScopes);
  const policies = useMemo(() => discoverApps(registry?.byId, scopes), [registry, scopes]);
  const sessions = useSessions();
  const main = window.pippiHost?.assistant;
  const pi = useWorkspace(PI_WORKSPACE, ["info"]);
  const models = useSessionModels(pi.kind === "ready" ? pi.held.data.info.workspace : undefined, "new");
  const { service, widgetApps, owners, page, target } = useAppDirectory(device, apps, !!catalog);
  const catalogApps = [...catalog?.apps ?? [], ...widgetApps];
  const inChat = page.kind === "app" && page.app.id === CodingApp;
  const coding = apps.find(app => app.id === CodingApp);
  const last = useRef<{ person: string; session: sdk.WorkspaceId } | undefined>(undefined);
  const ownerOfThing = useEffectEvent((thing: string) => owners.get(thing));
  useLayoutEffect(() => {
    if (!catalog || !sessions) return;
    const session = target && sessions.find(row => row.id === target.workspace);
    if (session && inChat && target?.kind === "workspace") {
      last.current = { person: catalog.person, session: session.id };
    }
    return device.onPromoted(id => {
      const active = target?.kind === "thing" ? owners.get(target.thing) : page.kind === "app" ? page.app.id : undefined;
      if (active !== id) return;
      const prior = last.current?.person === catalog.person ? last.current.session : undefined;
      const workspace = sessions.find(row => row.id === prior)?.id ?? session?.id;
      if (workspace && coding && id !== CodingApp) {
        links.replace({ kind: "workspace", workspace }, { kind: "app", app: coding.id });
      } else {
        const fallback = apps.find(app => app.id === (id === CodingApp ? HomeApp : CodingApp));
        if (fallback) redirect(homePath([], fallback.id));
      }
    });
  });
  const host = useHost<sdk.PiRoamPrincipal>();
  const person = catalog?.person;
  useLayoutEffect(() => {
    if (!person) return broker.bind(null);
    broker.bind(host, person, sdk, widgets, sessionSDK, ChatService, policies, chatSDK, hostProtocol);
  }, [broker, host, person, policies]);
  useLayoutEffect(() => () => broker.bind(null), [broker]);
  const { newChat, create } = useNewChat(device);
  const register = useAction(service);
  useLayoutEffect(() => {
    if (!service?.data.canManage) return;
    return device.onInstalled(async id => {
      if (widgetID(id)) await register.run(ctx => service.plain.membership({ app: id, installed: true }, ctx));
    });
  }, [device, service, register]);
  useLayoutEffect(() => {
    if (!catalog || !sessions) return void device.sync();
    if (main && (pi.kind === "loading" || pi.kind === "ready" && models.kind === "loading")) return;
    void device.sync({ ...catalog, apps: catalogApps.filter(a => policies.has(a.id) || !!widgetID(a.id)), sessions }, (active, mode) => {
      if (mode === "initial" && main) {
        if (models.kind === "ready" && firstOffered(models.rows)) void newChat("", main, true);
        else redirect(homePath([], HomeApp));
        return;
      }
      if (!coding) return;
      const workspace = sessions.find(row => row.id === active)?.id;
      if (workspace) links.open({ kind: "workspace", workspace }, { kind: "app", app: CodingApp });
      else navigate(homePath([], CodingApp));
    });
  });
  useLayoutEffect(() => {
    function route(href: string, event?: MouseEvent) {
      const { catalog, state } = device.snapshot();
      const target = catalog && state && ownerOf(href, location.origin, catalog, state);
      if (!target) return;
      const url = new URL(target.href);
      if (target.installed && url.pathname === "/" && !url.hash && url.searchParams.size === 1) {
        event?.preventDefault();
        event?.stopImmediatePropagation();
        void device.act({ op: "open", id: target.id, href: target.href });
      } else if (!event) navigate(url.pathname + url.search + url.hash);
    }
    function click(event: MouseEvent) {
      if (!plainClick(event)) return;
      const link = event.composedPath().find(node => node instanceof HTMLAnchorElement);
      if (!link || link.hasAttribute("download")) return;
      const thing = link.dataset.codingThing;
      const id = thing && ownerOfThing(thing);
      const params = new URL(link.href).searchParams;
      if (id && !link.hash && link.origin === location.origin && !link.pathname.includes("/-/") &&
          params.size === 1 && params.get("thing") === thing &&
          device.install.snapshot(id) === "open") {
        event.preventDefault();
        event.stopImmediatePropagation();
        void device.act({ op: "open", id });
        return;
      }
      route(link.href, event);
    }
    function receive(event: Event) {
      if (event instanceof CustomEvent && typeof event.detail === "string") route(event.detail);
    }
    window.addEventListener("click", click, true);
    window.addEventListener("pippi-route", receive);
    window.pippiInstall = device.install;
    const notify = () => window.dispatchEvent(new Event("pippi-install-change"));
    const unsubscribe = device.install.subscribe(notify);
    notify();
    return () => {
      window.removeEventListener("click", click, true);
      window.removeEventListener("pippi-route", receive);
      unsubscribe();
      if (window.pippiInstall === device.install) {
        delete window.pippiInstall;
        notify();
      }
      void device.sync();
    };
  }, [device]);
  const error = create.error ?? register.error;
  return error ? <div role="alert">{error}</div> : null;
}

function useNewChat(device: Device) {
  const host = useHost<sdk.PiRoamPrincipal>();
  const links = useLinks();
  const me = useMe();
  const person = me?.kind === "person" ? me.person : undefined;
  const [, fold] = usePageSlot(Folds);
  const create = useAction();
  async function newChat(app: string, assistant?: Assistant, initial = false, project?: sdk.WorkspaceId) {
    const result = await create.run(context => host.root(async ctx =>
      (await ctx.get(ChatService, { app })).create(assistant ? { main: assistant } : project ? { project } : {}, ctx), context));
    if (result.kind === "done" && person && device.snapshot().catalog?.person === person) {
      fold(previous => previous.filter(id => id !== app));
      const target = { kind: "workspace" as const, workspace: result.value.id };
      const to = { kind: "app" as const, app: CodingApp };
      if (initial) location.replace(links.href(target, to));
      else links.open(target, to);
    }
  }
  return { newChat, create };
}

function iconSource(icon: unknown) {
  if (typeof icon !== "string" || icon.length > 900 || !/^<svg[\s>]/.test(icon)) return;
  const svg = icon.includes("xmlns=") ? icon : icon.replace("<svg", '<svg xmlns="http://www.w3.org/2000/svg"');
  return "data:image/svg+xml," + encodeURIComponent(svg.toWellFormed());
}

function WidgetSuggestion({ call, device }: { call: ItemCall; device?: Device }) {
  const { t } = useMessages(messages);
  const links = useLinks();
  const me = useMe();
  const [art, setArt] = useState<{ src: string; pixels?: string | undefined }>();
  const widget = call.status === "done" && call.subject?.widget;
  const thing = typeof widget === "string" && widgetID(widgetPrefix + widget);
  const target = thing ? { kind: "thing" as const, workspace: call.session, thing } : undefined;
  const located = useLocate(target);
  if (target && located.kind === "loading") return <small>{t("waiting")}</small>;
  if (!target || located.kind !== "ready" || located.placement !== "here" ||
      located.row.kind !== WidgetKind.name || !located.row.letIn || me?.kind !== "person") return <small>{t("unavailable")}</small>;
  const id = widgetApp(target.thing);
  const title = located.row.name;
  const src = iconSource(call.subject?.icon);
  const pixels = src && art?.src === src ? art.pixels : undefined;
  const app = { id, title, href: new URL(homePath([], id), location.origin).href };
  return <article className={styles.suggestion}>
    {src && <img hidden={art?.src === src && !pixels && !!window.pippiBroker?.artwork} key={src} src={src} alt="" width={40} height={40}
      onError={() => setArt({ src })}
      onLoad={e => setArt({ src, pixels: window.pippiBroker?.artwork?.(e.currentTarget) })} />}
    <strong>{title}</strong>
    <a href={links.href(target, { kind: "view", view: WidgetView })}>{t("preview")}</a>
    {device && <DeviceSuggestion artwork={src && src !== art?.src ? null : pixels} device={device} app={app} person={me.person} session={call.session} />}
  </article>;
}

function AppSuggestion({ call, device }: { call: ItemCall; device?: Device }) {
  const { t } = useMessages(messages);
  const target = { kind: "workspace", workspace: call.session } as const;
  const access = sessionAccess(call.session, SessionWorkspace.name, useLocate(target));
  const { apps, catalog } = useApps(device ? null : target);
  if (!catalog || access === "loading") return <small>{t("waiting")}</small>;
  const app = suggestedApp(call, catalog);
  if (!app || access !== "ready") return <small>{t("unavailable")}</small>;
  const Icon = apps.find(item => item.id === app.id)?.icon ?? CodeIcon;
  return <article className={styles.suggestion}>
    <span data-pippi-icon={app.id}><Icon /></span><strong>{app.title}</strong><small>{app.id}</small>
    {device ? <DeviceSuggestion device={device} app={app} person={catalog.person} session={call.session} />
      : <a href={app.href} target="_blank" rel="noopener">{t("browser")}</a>}
  </article>;
}

function DeviceSuggestion({ device, artwork, ...suggestion }: Suggestion & { device: Device; artwork?: string | null | undefined }) {
  const { app } = suggestion;
  const { t } = useMessages(messages);
  const snapshot = useSyncExternalStore(device.subscribe, device.snapshot);
  const { busy, error, errorId } = snapshot;
  const action = localAction(snapshot, suggestion, location.origin);
  if (!action) return <small>{error ?? t(busy ? "waiting" : "unavailable")}</small>;
  return <>
    <button type="button" disabled={!!busy || artwork === null} data-app-id={app.id} data-pippi-action={action.op}
      style={{ color: "white", background: "#2362d4", font: "inherit", border: 0, borderRadius: 8, padding: "6px 12px",
        cursor: busy ? "default" : "pointer", opacity: busy ? .55 : 1 }}
      onClick={event => {
        if (!event.isTrusted || snapshot !== device.snapshot()) return;
        void device.act(artwork && action.op === "install" ? { op: "install", id: app.id, artwork } : action, app.href);
      }}>{t(action.op === "install" ? "installHere" : "openHere")}</button>
    {action.op === "open" && artwork && <button disabled={!!busy} onClick={event => {
      if (!event.isTrusted || snapshot !== device.snapshot()) return;
      void device.act({ op: "repair", id: app.id, artwork });
    }}>{t("useIcon")}</button>}
    {error && errorId === app.id && <small role="alert">{error}</small>}
  </>;
}

function Hub({ focus, device }: AppProps & { device?: Device }) {
  const [list, setList] = useState(false);
  return list || device ? <SessionPicker focus={focus} device={device} />
    : <Launcher focus={focus} listSessions={() => setList(true)} />;
}

function SessionPicker({ focus, device }: Pick<AppProps, "focus"> & { device?: Device }) {
  return <Launcher focus={focus} device={device} sessions={useSessions()} listSessions={() => {}} />;
}

function Launcher({ focus, device, sessions, listSessions }: Pick<AppProps, "focus"> & {
  device?: Device; sessions?: Catalog["sessions"]; listSessions(): void;
}) {
  const { t } = useMessages(messages);
  const [lookup, setLookup] = useState<sdk.ThingId>();
  const names = useTargetNames({ things: lookup ? [lookup] : [] });
  const based = useLinkHref();
  const [requested, setRequested] = useState<sdk.WorkspaceId>();
  const target = requested ? { kind: "workspace" as const, workspace: requested } : undefined;
  const located = useLocate(target);
  const access = requested ? sessionAccess(requested, SessionWorkspace.name, located) : undefined;
  const destination = access === "ready" ? target : focus;
  const { registry, apps, catalog } = useApps(destination);
  useLayoutEffect(() => {
    if (!catalog) return;
    if (sessions) catalog.sessions = sessions;
    const api: Window["pippi"] = {
      catalog,
      iconMask,
      listSessions,
      focus: id => setRequested(id as sdk.WorkspaceId),
      resolve(id) {
        const thing = widgetID(id);
        if (!thing) return catalog.apps.find(app => app.id === id)?.href ?? null;
        if (lookup !== thing) { setLookup(thing); return; }
        if (names.loading) return;
        if (names.things.get(thing)?.kind !== WidgetKind.name) return null;
        return new URL(based(homePath([], widgetApp(thing))), location.href).href;
      },
    };
    if (requested && access) api.session = { id: requested, access };
    window.pippi = api;
    return () => { if (window.pippi === api) delete window.pippi; };
  });
  if (!registry) return null;
  if (device) return <DeviceHub device={device} apps={apps} />;
  return <main style={{ padding: 32, overflow: "auto", height: "100%", boxSizing: "border-box" }}>
    <h1>{t("title")}</h1>
    <p>{t(apps.length ? "launch" : "empty")}</p>
    <div style={{ display: "grid", gap: 12, gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))" }}>
      {apps.map(app => {
        const { href, title, icon: Icon } = app;
        const reference = appReference(app, title);
        return <article key={app.id} style={{ display: "grid", gap: 8 }}>
          <a href={href} target="_blank" rel="noopener"
            style={{ color: "inherit", border: "1px solid currentColor", borderRadius: 12, padding: 20 }}
            onClick={event => {
              if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
              if (launch(app.id, href, window.open.bind(window))) event.preventDefault();
            }}><span data-pippi-icon={app.id} style={{ verticalAlign: "middle", marginRight: 8 }}><Icon /></span>{title}</a>
          <a download={`${app.id}.pippi.json`} style={{ fontSize: 13, color: "inherit" }}
            href={`data:application/json;charset=utf-8,${encodeURIComponent(JSON.stringify(reference))}`}>
            {t("exportApp")}
          </a>
        </article>;
      })}
    </div>
  </main>;
}

const policyFields = ["policies", "canManage", "supported"] as const;

function ChatAccess({ app }: { app: string }) {
  const { t } = useMessages(messages);
  const hold = useHeld(ChatService, { app: "" }, policyFields);
  const current = hold.kind === "ready" ? hold.held : undefined;
  const action = useAction(current);
  const policy = current?.data.policies[app];
  const supported = widgetID(app) || current?.data.supported.includes(app);
  if (!current?.data.canManage || !supported) return null;
  return <>
    <label>{t("policy")}
      <select disabled={action.pending} value={policy ?? ""} onChange={event => {
        const value = event.currentTarget.value as ChatPolicy | "";
        void action.run(ctx => current.plain.membership({ app, installed: !!value, ...(value && { policy: value }) }, ctx));
      }}>
        <option value="">{t("detached")}</option>
        <option value="auto">{t("automatic")}</option>
        {!widgetID(app) && <option value="ask">{t("ask")}</option>}
        <option value="off">{t("off")}</option>
      </select>
    </label>
    {action.error && <small role="alert">{action.error}</small>}
  </>;
}

function DeviceHub({ device, apps }: { device: Device; apps: ReturnType<typeof useApps>["apps"] }) {
  const { t } = useMessages(messages);
  const { catalog, state, busy, error, inspection } = useSyncExternalStore(device.subscribe, device.snapshot);
  const installed = new Map(state?.installed.map(app => [app.id, app]));
  const icons = new Map<string, ComponentType>(apps.map(app => [app.id, app.icon]));
  const available = new Set(catalog?.apps.map(app => app.id));
  const missing = state?.installed.filter(app => !available.has(app.id)) ?? [];
  const rows = [...catalog?.apps ?? [], ...missing.map(({ id, name }) => ({ id, title: name }))];
  function picker() {
    const value = state?.bindings.active;
    return <label>{t("active")}
      <select disabled={!!busy} value={value ?? ""} onChange={event => {
        const session = event.currentTarget.value;
        void device.act({ op: "select", ...(session && { session }) });
      }}>
        <option value="">{t("none")}</option>
        {value && !catalog?.sessions.some(session => session.id === value) &&
          <option disabled value={value}>{t("unavailable")}</option>}
        {catalog?.sessions.map(session => <option key={session.id} value={session.id}>{session.title}</option>)}
      </select>
    </label>;
  }
  function button(id: string, op: "install" | "open" | "repair" | "inspect" | "remove") {
    return <button disabled={!!busy} data-app-id={id} data-pippi-action={op}
      onClick={() => void device.act({ op, id })}>{t(op)}</button>;
  }
  return <main className={styles.hub}>
    <section>
      <header><h1>{t("library")}</h1>
        {apps.some(app => app.id === CodingApp) &&
          <button data-pippi-action="chat" disabled={!state || !!busy} onClick={device.chat}>{t("chat")}</button>}
        <button disabled={!catalog || !!busy} onClick={() => void device.act({ op: "list" })}>{t(busy ? "working" : "refresh")}</button>
      </header>
      {error && <p role="alert">{error}</p>}
      {!catalog && <p role="status">{t("waiting")}</p>}
      {state && <>
        {picker()}
        {!rows.length && <p>{t("empty")}</p>}
        <div className={styles.cards}>{rows.map(({ id, title }) => {
          const Icon = icons.get(id) ?? CodeIcon;
          const local = installed.get(id);
          const listed = available.has(id);
          return <article key={id} aria-label={title}>
            <header>
              <span data-pippi-icon={id}><Icon /></span>
              <strong>{title}<small>{listed ? local?.bundleID ?? id : t("unavailable")}</small></strong>
              {listed && button(id, local ? "open" : "install")}
            </header>
            {listed && <ChatAccess app={id} />}
            {local && <>
              <footer>{button(id, "inspect")}{listed && button(id, "repair")}{button(id, "remove")}</footer>
              {inspection?.id === id && <small role="status">{t(inspection.healthy ? "healthy" : "damaged")}</small>}
            </>}
          </article>;
        })}
        {catalog && apps.filter(app => !available.has(app.id)).map(({ id, title, icon: Icon, href }) =>
          <article key={id}><header><span data-pippi-icon={id}><Icon /></span>
            <strong>{title}<small>{id}</small></strong><a href={href}>{t("open")} · {product}</a>
          </header></article>)}
        </div>
      </>}
    </section>
  </main>;
}

const PipIcon = forwardRef<SVGSVGElement, SVGProps<SVGSVGElement> & { size?: number | string }>(
  ({ size = 20, ...props }, ref) => <svg ref={ref} width={size} height={size} {...props}
    viewBox="0 0 320 320" fill="currentColor" aria-hidden="true">
    <path fillRule="evenodd" d="M55 294V73Q55 35 93 35H182A104 104 0 0 1 182 243H128L71 301Q55 314 55 294Z
      M108 139a70 70 0 1 0 140 0a70 70 0 1 0-140 0M142 139a36 36 0 1 0 72 0a36 36 0 1 0-72 0" />
  </svg>,
);

export default defineFacet((_host, self) => {
  serveAppScopes(_host);
  self.contribute(Translations, messages.translations);
  const bridge = (window as Window & { webkit?: { messageHandlers?: { pippiDevice?: DeviceBridge } } })
    .webkit?.messageHandlers?.pippiDevice;
  const device = window === window.top && bridge ? connectDevice(bridge, iconMask) : undefined;
  if (device) {
    const broker = compatibleBroker(window.pippiBroker);
    pageHold(self, () => broker ? <DeviceHold device={device} broker={broker} /> : <IncompatibleHost device={device} />);
    composerPart(self, { slot: "below", part: pippiHost.id("promotion"), component: () => <PromotedTab device={device} /> });
    const { install } = device;
    self.contribute(Components, [componentOf(InstallControl, ({ id, children }) => {
      const action = useSyncExternalStore(install.subscribe, () => install.snapshot(id));
      const [failed, setFailed] = useState(false);
      if (action !== "install" && action !== "open") return null;
      return children(action, (content, className) => <button type="button" className={className}
        data-pippi-icon={id} data-pippi-action={action} onClick={async event => {
          if (!event.isTrusted) return;
          setFailed(false);
          try { await install.act(id, action); }
          catch (error) { setFailed(!(error instanceof Error && error.message === "Cancelled")); }
        }}>{content}</button>, failed);
    })]);
    self.contribute(CodingRailSections, [{
      part: pippiHost.id("apps"), slot: "body", order: 20,
      component: ({ model }) => <AppRail device={device} model={model} />,
    }]);
    self.contribute(CodingRailRows, [{
      kind: WidgetKind.name,
      actions: [{
        id: pippiHost.id("install"), title: messages.message("installHere"), order: 75,
        appliesTo: (row: RailRow) => row.kind === "thing" && row.letIn && install.snapshot(widgetApp(row.thing)) === "install",
        run: async (row: RailRow) => {
          if (row.kind === "thing") await install.act(widgetApp(row.thing), "install");
        },
      }],
    }]);
  }
  switchesPage(self, PipTools, {
    makeRow: CheckRow, title: messages.message("title"), icon: PipIcon, switches,
    note: messages.message("toolsNote"), hiddenLine: messages.message("hidden"),
    labels: { custom: { label: messages.message("custom") }, propose: { label: messages.message("propose") }, widget: { label: messages.message("widget") } },
  });
  for (const [name, Card] of [[propose, AppSuggestion], [proposeWidget, WidgetSuggestion]] as const) {
    toolCard(self, name, {
      describe: () => ({ kind: "tool", verb: messages.message("proposed") }),
      standalone: true,
      item: ({ call }) => <Card call={call} device={device} />,
    });
  }
  const ids = new URL(location.href).searchParams.getAll("app");
  const thing = ids.length === 1 && widgetID(ids[0]!);
  if (thing) appView(self, { id: widgetApp(thing), listed: false,
    title: messages.message("title"), icon: CodeIcon, component: () => <WidgetApp thing={thing} /> });
  appView(self, { id: PipApp, title: messages.message("title"), icon: PipIcon,
    component: props => <Hub {...props} device={device} /> });
});

const Folds = plugin(pippiHost.name).pageSlot<string[]>("app-folds", {
  initial: [], stored: { version: 1, schema: arr(str()) },
});

function AppRail({ device, model }: { device: Device; model: RailModel }) {
  const { t } = useMessages(messages);
  const { apps, links } = useApps();
  const { snapshot, service, rows, members, owners } = useAppDirectory(device, apps);
  const { catalog, state, busy } = snapshot;
  const [folded, fold] = usePageSlot(Folds);
  const { newChat, create } = useNewChat(device);
  const level = model.source.useLevel(model.root, model.rootPath);
  const sessions = level.kind === "ready" ? model.level(level.value).sessions : [];
  const installed = new Set(state?.installed.map(app => app.id));
  const things = new Map([...owners].map(([thing, app]) => [app, thing as sdk.ThingId]));
  const { things: names } = useTargetNames({ things: [...things.values()] });
  if (!service) return null;
  const ids = new Set([...members, ...installed, window.pippiHost?.featuredApp]);
  const listed = catalog?.apps.filter(app => ids.has(app.id) || (!widgetID(app.id) && things.has(app.id))) ?? [];
  listed.sort((a, b) => Number(installed.has(b.id)) - Number(installed.has(a.id)) || a.title.localeCompare(b.title));
  const groups = [{ id: "", title: product }, ...listed];
  const other = "_other";
  const visible = new Set(groups.map(app => app.id));
  const groupOf = new Map(rows.map(row =>
    [String(row.id), row.origin !== null && visible.has(row.origin) ? row.origin : other]));
  if ([...groupOf.values()].includes(other)) groups.push({ id: other, title: t("other") });
  return <nav aria-label={product}>
    {groups.map(({ id, title }) => {
      const local = installed.has(id);
      const app = apps.find(a => a.id === id);
      const Icon = id ? app?.icon ?? CodeIcon : PipIcon;
      const thing = things.get(id);
      const row = thing && names.get(thing);
      const target = row && { kind: "thing" as const, workspace: row.workspace, thing: row.thing };
      const collapsed = folded.includes(id);
      const toggle = () => fold(collapsed ? folded.filter(key => key !== id) : [...folded, id]);
      const open = () => {
        if (!id) void newChat("", window.pippiHost?.assistant);
        else if (local) void device.act({ op: "open", id });
        else if (target) links.open(target);
        else if (app) navigate(homePath([], app.id));
        else toggle();
      };
      return <section key={id} data-pippi-group={title}>
        <div className={styles.appHead}>
          <button aria-label={title} aria-expanded={!collapsed} onClick={toggle} className={styles.chevron}>›</button>
          <button className={styles.launch} onClick={open} title={title} data-pippi-launch={id}>
            {id !== other && <span data-pippi-icon={id}><Icon /></span>}<strong>{title}</strong>
          </button>
          {local && <small>{t("installed")}</small>}
          {id !== other && <NewChat projectTitle={t("project")} app={id} className={styles.plus} disabled={create.pending}
            title={`${t("create")} · ${title}`} onCreate={project => newChat(id, undefined, false, project)} />}
          {id && id !== other && <AppMenu {...{ id, title, local, busy: !!busy, device, open }} settings={() =>
            target ? links.open(target, { kind: "settings" }) : navigate(homePath([], PipApp))} />}
        </div>
        {!collapsed && sessions.map(row => row.kind === "workspace" && groupOf.get(row.workspace) === id &&
          <div key={row.workspace} className={styles.session}><RailRowView row={row} model={model} /></div>)}
      </section>;
    })}
    {create.error && <div role="alert">{create.error}</div>}
  </nav>;
}

function AppMenu({ id, title, local, busy, device, open, settings }: {
  id: string; title: string; local: boolean; busy: boolean; device: Device; open(): void; settings(): void;
}) {
  const { t } = useMessages(messages);
  return <Menu.Root>
    <Menu.Trigger title={`${t("more")} · ${title}`} data-pippi-more={id}>⋯</Menu.Trigger>
    <Menu.Portal>
      <Menu.Positioner align="end" sideOffset={4}>
        <Menu.Popup>
          <Menu.Item disabled={busy} onClick={open}>{t(local ? "openHere" : "open")}</Menu.Item>
          <Menu.Item onClick={settings}>{t("settings")}</Menu.Item>
          <Menu.Item disabled={busy} data-pippi-action={local ? "remove" : "install"} onClick={() =>
            void device.act({ op: local ? "remove" : "install", id })}>{t(local ? "removeHere" : "installHere")}</Menu.Item>
        </Menu.Popup>
      </Menu.Positioner>
    </Menu.Portal>
  </Menu.Root>;
}
