import {
  allow, ArchivedList, arr, bool, constant, type Ctx, deny, type FacetHost, forbidden, invalid, keyedEntries, kindNameOf, map, NO_KIND,
  method, obj, opt, PersonId, PI_WORKSPACE, type PiRoamPrincipal, RolePlaces, SessionId, sessionOf, type Static,
  str, type TableItem, TargetNames, ThingId, ThingsList, uuidv7, whileFollowed, until, withTicks, Workspace, WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { WidgetKind } from "@earendil-works/pi-roam/v1/html-widgets";
import { callerKey, ThingKinds, OwnerAccess, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { Assistant, Chat, ChatContext, ChatPolicy, type ChatRow, widgetID, widgetPrefix } from "./chat.ts";
import { pippiHost } from "./plugin.ts";

const ChatOrigin = obj({ id: SessionId, creator: PersonId, app: str(), main: opt(Assistant) });
export type ChatOrigin = Static<typeof ChatOrigin>;
const ChatMember = obj({ app: str(), thing: ThingId, source: opt(WorkspaceId), policy: ChatPolicy });
export type ChatMember = Static<typeof ChatMember>;

export const ChatRegistry = pippiHost.local("chat-registry", {
  version: 1,
  params: {},
  members: {
    origins: arr(ChatOrigin),
    supported: whileFollowed(arr(str())),
    members: whileFollowed(arr(ChatMember)),
    bind: method(ChatOrigin),
    install: method(obj({ app: str(), installed: bool(), thing: opt(ThingId), source: opt(WorkspaceId), policy: opt(ChatPolicy) })),
  },
});

const origins = pippiHost.document("chat-origins", {
  version: 1, persist: true,
  schema: obj({ cluster: WorkspaceId, bySession: map(ChatOrigin) }),
  initial: () => ({ cluster: PI_WORKSPACE, bySession: {} }),
  checkpointWhen: (_value, _ops, info) => info.deltasSinceBase >= 64,
});
const installs = pippiHost.document("chat-installs", {
  version: 1, persist: true,
  schema: obj({ cluster: WorkspaceId, removed: map(bool()), byApp: map(ChatMember) }),
  initial: () => ({ cluster: PI_WORKSPACE, removed: {}, byApp: {} }),
  checkpointWhen: () => true,
});

async function widgetThing(app: string, ctx: Ctx<PiRoamPrincipal>) {
  const id = widgetID(app);
  if (!id) throw invalid("args", "Unsupported Pippi app");
  const targets = await ctx.get(TargetNames, { things: id, workspaces: "", at: PI_WORKSPACE });
  const names = await targets.things.watch(ctx);
  const target = names.value.rows[0];
  await names.stop();
  if (target?.kind !== WidgetKind.name || target.thing !== id) throw forbidden("Widget unavailable");
  return { thing: target.thing, source: target.workspace };
}

const Personas = pippiHost.registry<Record<string, string>, ReadonlyMap<string, TableItem<string>>>("personas", { version: 1 });

export function serveChat(host: FacetHost<PiRoamPrincipal>) {
  host.serve(Personas, { compose: (table, { report }) => keyedEntries(table, entries => entries, report) });
  host.serve(ChatRegistry, (_params, self) => {
    const things = self.get(Things, {});
    const pi = self.follow(async (_observer, ctx) => ({ value: await things.pi({}, ctx), detach() {} }));
    const kinds = self.registry(ThingKinds);
    const global = self.get(ThingsList, { workspace: PI_WORKSPACE, kind: NO_KIND, from: "here" });
    const resources = self.derive([global.list, kinds], ([list, registry]) => {
      const result: Record<string, ThingId> = {};
      for (const row of list.rows) {
        const kind = registry.get(row.kind)?.value;
        if (!row.fixed || !row.available || row.hidden || kind?.for.pippiChat !== "agents") continue;
        const app = row.kind.slice(0, row.kind.lastIndexOf(".")) + ".app";
        result[app] = row.thing;
      }
      return result;
    });
    const records = self.document(origins);
    const apps = self.document(installs);
    return {
      supported: self.derive([resources], ([seeds]) => Object.keys(seeds)),
      origins: self.derive([records, pi], ([data, cluster]) => data.cluster === cluster ? Object.values(data.bySession) : []),
      members: self.derive([apps, resources, pi], ([data, seeds, cluster]) => {
        if (data.cluster && data.cluster !== cluster) return [];
        const members = Object.values(data.byApp).filter(row => !!widgetID(row.app));
        for (const [app, thing] of Object.entries(seeds)) {
          if (!data.removed[app]) members.push({ app, thing, policy: data.byApp[app]?.policy ?? "auto" });
        }
        return members;
      }),
      bind: (origin, ctx) => self.tx(async tx => {
        const data = await tx.draft(records);
        if (data.cluster && data.cluster !== pi.value) throw forbidden("Wrong Pi");
        if (data.bySession[origin.id]) throw forbidden("This chat already has an origin");
        data.cluster = pi.value;
        if (origin.main && Object.values(data.bySession).some(r => r.creator === origin.creator && r.main === origin.main)) {
          throw forbidden("Main chat already bound");
        }
        data.bySession[origin.id] = origin;
        return null;
      }, ctx),
      install: async ({ app, thing, source, installed, policy }, ctx) => {
        const seeds = await until(resources, () => true, ctx);
        return self.tx(async tx => {
          const data = await tx.draft(apps);
          if (data.cluster && data.cluster !== pi.value) throw forbidden("Wrong Pi");
          data.cluster = pi.value;
          if (!widgetID(app)) {
            if (!seeds[app]) throw invalid("args", "Unsupported Pippi app");
            if (installed) delete data.removed[app];
            else data.removed[app] = true;
          }
          if (!installed) delete data.byApp[app];
          else {
            const target = seeds[app] ?? thing;
            if (!target) throw forbidden("App unavailable");
            data.byApp[app] = { app, thing: target, ...(source ? { source } : {}), policy: policy ?? data.byApp[app]?.policy ?? "auto" };
          }
          return null;
        }, ctx);
      },
    };
  });

  host.serve(ChatContext, (_params, principal, _admitted, self) => {
    if (principal.kind !== "worker") throw forbidden("A session is required");
    const registry = self.get(ChatRegistry, {});
    const record = self.derive([registry.origins], ([rows]) => rows.find(row => row.id === principal.session) ?? null);
    return {
      origin: self.derive([record], ([row]) => row?.app ?? null),
      persona: self.derive([record, self.registry(Personas)], ([row, prompts]) => {
        const key = row?.main ? `main:${row.main}` : row?.app && `app:${row.app}`;
        return key ? prompts.get(key)?.value ?? null : null;
      }),
      main: self.derive([record], ([row]) => row?.main ?? null),
    };
  }, {
    admit: (_params, principal) => constant(principal.kind === "worker" ? allow({}) : deny("A session is required")),
  });

  host.serve(Chat, ({ app }, principal, _admitted, self) => {
    if (principal.kind !== "person") throw forbidden("Chat requires a person");
    const registry = self.get(ChatRegistry, {});
    const owner = self.get(OwnerAccess, { callerKey: callerKey(principal) });
    const canManage = self.derive([owner.owner], ([owns]) => owns && app === "");
    const visible = self.derive([registry.members, canManage], ([members, manage]) =>
      members.filter(row => manage || row.app === app));
    const live = self.get(RolePlaces, {
      under: PI_WORKSPACE, kind: SessionWorkspace.name, containers: false, makes: "", activity: true,
    });
    const projects = self.get(RolePlaces, {
      under: PI_WORKSPACE, kind: Project.name, containers: false, makes: SessionWorkspace.name, activity: false,
    });
    const archive = self.get(ArchivedList, { workspace: PI_WORKSPACE, screen: uuidv7() });
    self.on(archive.list, async ({ value }, ctx) => {
      if (value.moreAfter) await archive.more(ctx);
    });
    const creator = principal.person;
    const pending = new Map<Assistant, Promise<{ id: SessionId }>>();
    async function create(ctx: Ctx<PiRoamPrincipal>, main?: Assistant, project?: WorkspaceId) {
      if (main) {
        const existing = registry.origins.value.find(row => row.creator === creator && row.main === main);
        if (existing) {
          const info = (await ctx.get(Workspace, { workspace: existing.id })).info.value;
          if (!info.present || !info.private) throw forbidden("Restore your private main chat to continue");
          return { id: existing.id };
        }
      }
      if (app.startsWith(widgetPrefix)) await widgetThing(app, ctx);
      const place = withTicks(await ctx.get(Workspace, { workspace: project ?? PI_WORKSPACE }), "make");
      if (!place || (project !== undefined && place.info.value.kind !== Project.name)) {
        throw forbidden("Cannot create a session here");
      }
      const { workspace } = await place.makeWorkspace({
        kind: SessionWorkspace.name, name: main ?? "New chat", input: { shared: false, nameFromFirstMessage: !main },
      }, ctx);
      const id = sessionOf(workspace);
      await registry.bind({ id, creator, app, ...(main && { main }) }, ctx);
      return { id };
    }
    return {
      canManage,
      projects: self.derive([projects.list], ([list]) => list.rows.map(row => ({
        id: row.workspace, name: row.path.slice(1).map(step => step.name).join(" › ") || row.name,
      })).sort((a, b) => a.name.localeCompare(b.name))),
      supported: self.derive([registry.supported, canManage], ([apps, manage]) => manage ? apps : []),
      members: self.derive([visible], ([rows]) => rows.map(row => row.app)),
      policies: self.derive([visible], ([rows]) => Object.fromEntries(rows.map(row => [row.app, row.policy]))),
      sessions: self.derive([live.list, archive.list, registry.origins], ([active, past, bound]) => {
        const origins = new Map(bound.map(row => [row.id, row.app]));
        const rows: ChatRow[] = [];
        const recent = [...active.rows].sort((a, b) => (b.activity?.touchedAt ?? 0) - (a.activity?.touchedAt ?? 0));
        for (const [list, archived] of [[recent, false], [past.rows, true]] as const) {
          for (const row of list) {
            if (row.kind !== SessionWorkspace.name) continue;
            const id = sessionOf(row.workspace);
            const origin = origins.get(id) ?? null;
            if (!app || origin === app) rows.push({ id, title: row.name, origin, archived });
          }
        }
        return rows;
      }),
      create: (input, ctx) => {
        if ("project" in input) return create(ctx, undefined, input.project);
        const { main } = input;
        if (!main) return create(ctx);
        if (app) throw forbidden("Only the root can open main chats");
        const current = pending.get(main);
        if (current) return current;
        const result = create(ctx, main).finally(() => pending.delete(main));
        pending.set(main, result);
        return result;
      },
      membership: async ({ app, installed, policy }, ctx) => {
        if (!canManage.value) throw forbidden("Only a Pi owner may manage apps");
        const target = installed && widgetID(app) ? await widgetThing(app, ctx) : undefined;
        if (!canManage.value) throw forbidden("Only a Pi owner may manage apps");
        return registry.install({ app, installed, ...target, policy }, ctx);
      },
    };
  }, {
    admit: ({ app }, principal) => constant(principal.kind === "person" && (!app || kindNameOf(app))
      ? allow({}) : deny("Chat requires a person and a valid app")),
  });
}
