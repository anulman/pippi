import {
  callerKeyOf, forbidden, type Static, type Ctx, NO_THING, type PiRoamPrincipal, type SessionId, ShareList,
  idOf, withTicks, type ThingId, until, Workspace, type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { SessionAccess, Things } from "@earendil-works/pi-roam/v1/server";
import { WidgetKind } from "@earendil-works/pi-roam/v1/html-widgets";
import { ChatRegistry } from "./chat-server.ts";
import { type ChatPolicy, widgetID, WidgetAction, WidgetResult } from "./chat.ts";

type Context = Ctx<PiRoamPrincipal>;
export async function chatAccess(session: SessionId, thing: ThingId, ctx: Context, source?: WorkspaceId): Promise<ChatPolicy> {
  const registry = await ctx.get(ChatRegistry, {});
  const origin = registry.origins.value.find(row => row.id === session);
  const member = (await until(registry.members, () => true, ctx)).find(row => row.thing === thing);
  if (!member || member.policy === "off") return "off";
  if (!origin || member.policy === "ask" || (origin.app && origin.app !== member.app)) return "ask";
  const { creator } = origin;
  const callerKey = callerKeyOf({ kind: "person", person: creator });
  const access = (await ctx.get(SessionAccess, { session, callerKey })).answer.value;
  const info = (await ctx.get(Workspace, { workspace: session })).info.value;
  if (!access?.ticks.includes("send") || !info.present || !info.private) return "ask";
  const rows = async (workspace: WorkspaceId, thing: ThingId | typeof NO_THING) =>
    (await until((await ctx.get(ShareList, { workspace, thing })).list, () => true, ctx)).rows;
  for (const target of [NO_THING, access.agentThing] as const) {
    const others = (await rows(session, target)).filter(({ party }) => party.kind !== "person" || party.person !== creator);
    const [agent] = others;
    if (others.length !== 1 || agent?.party.kind !== "agent" || agent.party.session !== session ||
        (agent.role !== "editor" && agent.role !== "admin")) return "ask";
  }
  const things = await ctx.get(Things, {});
  const pi = source ?? await things.pi({}, ctx);
  const rights = async (target: WorkspaceId | ThingId) =>
    (await things.answerOf({ workspace: pi, thing: target, callerKey }, ctx))?.ticks ?? [];
  if (!(await rights(pi)).includes("share") || !(await rights(thing)).includes("write")) return "ask";
  const agent = callerKeyOf({ kind: "agent", session });
  const direct = (workspace: WorkspaceId) => things.answerOf({ workspace, thing, callerKey: agent }, ctx);
  if (source === session) {
    if (!(await direct(session))?.ticks.includes("write")) return "ask";
  } else {
    const assigned = async (target: ThingId | typeof NO_THING) =>
      (await rows(pi, target)).some(({ party }) => party.kind === "agent" && party.session === session);
    if (await assigned(thing)) return "ask";
    if (source && (await assigned(NO_THING) || await direct(session) || await direct(source))) return "ask";
  }
  return (await until(registry.members, () => true, ctx)).some(row => row.thing === thing && row.policy === "auto") ? "auto" : "off";
}

export async function editWidget(session: SessionId, action: Static<typeof WidgetAction>, ctx: Context, worker: Context): Promise<Static<typeof WidgetResult>> {
  const registry = await ctx.get(ChatRegistry, {});
  const members = await until(registry.members, () => true, ctx);
  const apps = [];
  for (const { app, thing, source, policy } of members) {
    if (policy !== "auto" || widgetID(app) !== thing || (action.op !== "list" && action.widget !== thing)) continue;
    if (!source || await chatAccess(session, thing, ctx, source) !== "auto") continue;
    const widget = idOf(WidgetKind, { thing, kind: WidgetKind.name })!;
    if (action.op === "list") {
      const name = await (await ctx.get(Things, {})).nameOf({ thing }, ctx);
      if (name !== null) apps.push({ widget, name });
      continue;
    }
    const caller = source === session ? worker : ctx;
    const ref = withTicks(await caller.get(WidgetKind.contract, { workspace: source, thing: widget }), "source", "write");
    if (!ref) break;
    if (action.op === "edit") return { version: await ref.edit({ edits: action.edits }, caller) };
    const { version, html } = await ref.readVersion({}, caller);
    return { version, html };
  }
  if (action.op === "list") return { apps };
  throw forbidden("This chat cannot edit that widget app.");
}
