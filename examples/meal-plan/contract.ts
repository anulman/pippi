import {
  arr, bool, checkValue, type Ctx, editor, forbidden, type IdOf, lit, method, nul, obj, oneOf, opt, participant,
  PI_WORKSPACE, plugin, type PiRoamPrincipal, Request, type RequestId, Server, ShareList, type Static, str, union,
  until, withTicks, Workspace,
} from "@earendil-works/pi-roam/v1";
import { MealApp, meals } from "./plugin.ts";

export const messages = meals.messages({
  en: {
    install: "Install on this Mac", open: "Open on this Mac", installed: "Installed",
    failed: "Couldn’t complete the request. Try again or check the app library.",
    title: "Meal Plan", read: "View the menu and shopping list", write: "Plan meals and shop", reader: "Meal reader",
    accessRead: "Let this chat read the menu and shopping list?",
    accessEdit: "Let this chat read, create and edit the menu and shopping list?",
    effects: "This makes the chat private. Its agents, including subagents, keep access to Meal Plan until you revoke it in Share. Anyone who can direct them can use this access.",
    allowRead: "Allow reading", allowEdit: "Allow editing", decline: "Decline",
    unavailable: "You need permission to share Meal Plan and access to the requesting chat.",
    replyFailed: "Could not send the reply. Check Meal Plan sharing before you retry.",
    full: "The shopping list is full. Remove an item before adding another.",
    changed: "Someone changed this dinner. Cancel to see their edit, then try again.",
    missing: "Create the week first.",
    access: "Ask a Pi admin to share Meal Plan with you.", loading: "Opening Meal Plan…",
    start: "Create week", intro: "Start a shared dinner menu and shopping list for this Pi.",
    empty: "Nobody has started the week yet.", viewOnly: "View only", shared: "Shared on this Pi",
    menu: "Dinner menu", shopping: "Shopping list", addMeal: "Add dinner", noMeal: "Unplanned",
    item: "Grocery item", add: "Add", remove: (item: string) => `Remove ${item}`,
    save: "Save", cancel: "Cancel", edit: (day: string) => `Edit ${day} dinner`,
    outOf: (n: number, total: number) => `${n} of ${total}`, allSet: "All packed!",
    groceries: "Add groceries as you plan each dinner.",
    Monday: "Monday", Tuesday: "Tuesday", Wednesday: "Wednesday", Thursday: "Thursday",
    Friday: "Friday", Saturday: "Saturday", Sunday: "Sunday",
  },
  de: {
    install: "Auf diesem Mac installieren", open: "Auf diesem Mac öffnen", installed: "Installiert",
    failed: "Aktion fehlgeschlagen. Versuche es erneut oder öffne die App-Liste.",
    title: "Speiseplan", read: "Speiseplan und Einkaufsliste anzeigen", write: "Mahlzeiten planen und einkaufen", reader: "Speiseplan lesen",
    accessRead: "Darf dieser Chat den Speiseplan und die Einkaufsliste lesen?",
    accessEdit: "Darf dieser Chat den Speiseplan und die Einkaufsliste lesen, erstellen und bearbeiten?",
    effects: "Der Chat wird privat. Seine Agenten, auch Unteragenten, behalten den Zugriff, bis du ihn in der Freigabe widerrufst. Wer ihnen Anweisungen geben kann, kann diesen Zugriff nutzen.",
    allowRead: "Lesen erlauben", allowEdit: "Bearbeiten erlauben", decline: "Ablehnen",
    unavailable: "Du brauchst Zugriff auf den anfragenden Chat und musst den Speiseplan freigeben dürfen.",
    replyFailed: "Antwort fehlgeschlagen. Prüfe vor einem neuen Versuch die Freigabe des Speiseplans.",
    full: "Die Einkaufsliste ist voll. Entferne zuerst einen Eintrag.",
    changed: "Dieses Abendessen hat sich geändert. Brich ab und versuche es erneut.",
    missing: "Erstelle zuerst den Wochenplan.",
    access: "Bitte einen Pi-Admin, den Speiseplan mit dir zu teilen.", loading: "Speiseplan wird geöffnet…",
    start: "Woche erstellen", intro: "Plane das Abendessen und den Einkauf gemeinsam auf diesem Pi.",
    empty: "Noch kein Wochenplan vorhanden.", viewOnly: "Nur lesen", shared: "Auf diesem Pi geteilt",
    menu: "Abendessen", shopping: "Einkaufsliste", addMeal: "Essen hinzufügen", noMeal: "Offen",
    item: "Artikel", add: "Hinzufügen", remove: (item: string) => `${item} entfernen`,
    save: "Speichern", cancel: "Abbrechen", edit: (day: string) => `Abendessen bearbeiten: ${day}`,
    outOf: (n: number, total: number) => `${n} von ${total}`, allSet: "Alles eingepackt!",
    groceries: "Füge die Zutaten für deine Gerichte hinzu.",
    Monday: "Montag", Tuesday: "Dienstag", Wednesday: "Mittwoch", Thursday: "Donnerstag",
    Friday: "Freitag", Saturday: "Samstag", Sunday: "Sonntag",
  },
});

export const days = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] as const;
const day = oneOf(...days);
export const dinnerLimit = 140;
export const itemLimit = 80;
export const listLimit = 100;
const dinner = str({ max: dinnerLimit });
const item = str({ min: 1, max: itemLimit, pattern: "\\S" });
const menu = arr(obj({ day, dinner }), { max: days.length });
export const WeekState = obj({
  plan: union([nul(), obj({ menu, shopping: arr(obj({ item, checked: bool() }), { max: listLimit }) })]),
});
export type WeekState = Static<typeof WeekState>;
export const Create = obj({ menu: opt(menu), shopping: opt(arr(item, { max: listLimit })) });
const Edit = union([
  obj({ kind: lit("meal"), day, dinner, previous: opt(dinner) }),
  obj({ kind: lit("add"), item }),
  obj({ kind: lit("check"), item, checked: bool() }),
  obj({ kind: lit("remove"), item }),
]);
export type Edit = Static<typeof Edit>;
export const Update = obj({ edits: arr(Edit, { min: 1, max: listLimit + days.length }) });

export const AccessRequest = meals.request("access", {
  version: 1,
  input: obj({ access: oneOf("read", "edit") }),
  answer: obj({}),
  raisedBy: "agents",
  workerRaise: true,
  answeredBy: { atLeast: editor },
  describe: ({ access }) => `Allow this chat to ${access} Meal Plan?`,
});

export const Reader = meals.role("reader", { label: messages.message("reader") });
const FirstWeek = meals.thing("week", {
  version: 1,
  seed: { name: "Meal Plan", input: {} },
  state: { week: WeekState },
  methods: { create: method(Create), update: method(Update) },
  ticks: {
    read: { label: messages.message("read"), gives: ["week"], atLeast: [editor, Reader] },
    write: { label: messages.message("write"), gives: ["read", "create", "update"], atLeast: editor },
  },
});

export const ChatOperation = union([
  obj({ op: lit("read") }),
  obj({ op: lit("create"), input: Create }),
  obj({ op: lit("update"), input: Update }),
]);
export type ChatOperation = Static<typeof ChatOperation>;
export const Week = FirstWeek.evolve(e => e
  .addMethod("chat", ChatOperation, WeekState)
  .addMethod("policy", obj({}), oneOf("auto", "ask", "off"))
  .addTick("pippiChat", { label: messages.message("write"), gives: ["chat", "policy"] }),
{ for: { pippiChat: "agents" }, atLeast: { pippiChat: participant } });

export const Consent = meals.remote("consent", {
  version: 1, params: {}, hostAddress: () => Server(), admission: obj({}),
  methods: { check: method(obj({ request: opt(str<RequestId>({ min: 1, max: 128 })) })) },
});

export const WeekLink = meals.remote("link", {
  version: 1,
  params: {},
  hostAddress: () => Server(),
  admission: obj({}),
  state: { thing: union([str<IdOf<typeof Week>>(), nul()]) },
});

export const mealScope = {
  id: MealApp,
  async bindings(ctx: Ctx<PiRoamPrincipal>, person: string) {
    const root = { workspace: PI_WORKSPACE };
    const place = await ctx.get(Workspace, root);
    const { workspace } = place.info.value;
    const link = await ctx.get(WeekLink, {});
    const thing = (await until(link.thing, Boolean, ctx))!;
    const params = { workspace, thing };
    const board = await ctx.get(Week.contract, params);
    return [
      { type: WeekLink, params: {}, admission: {}, read: ["thing"] },
      { type: Workspace, params: root, admission: { workspace }, read: ["info"] },
      { type: Week.contract, params, admission: { caller: { kind: "person", person } }, read: ["week", "name"],
        allow: board.granted.has("write") ? ["create", "update"] : [] },
    ];
  },
};
export const pippiHost = plugin("pippi.host");
export const AppScopes = pippiHost.registry<readonly (typeof mealScope)[], unknown>("app-scopes", { version: 1 });

function isAccess(value: unknown): value is Static<typeof AccessRequest.input> {
  return checkValue(AccessRequest.input, value) === undefined;
}

export async function approveAccess(request: RequestId, ctx: Ctx<PiRoamPrincipal>) {
  const reply = withTicks(await ctx.get(Request, { request }), "view", "respond");
  const share = withTicks(await ctx.get(Workspace, { workspace: PI_WORKSPACE }), "share");
  const thing = (await ctx.get(WeekLink, {})).thing.value;
  if (!reply || !share || !thing) throw forbidden("You cannot share Meal Plan for this request.");
  const list = await ctx.get(ShareList, { workspace: share.info.value.workspace, thing });
  const view = await reply.read({}, ctx);
  const session = view.conversation?.session;
  if (!session || session !== view.workspace || !view.canAnswer || view.type !== AccessRequest.name || !isAccess(view.input)) {
    throw forbidden("This Meal Plan request is not open to you.");
  }
  const party = { kind: "agent", session } as const;
  const { rows } = await until(list.list, () => true, ctx);
  const row = rows.find(row => row.party.kind === "agent" && row.party.session === session);
  await (await ctx.get(Consent, {})).check({ request }, ctx);
  if (row?.role !== "editor" && row?.role !== "admin") {
    if (view.input.access === "edit") {
      await share.setRole({ thing, party, role: "editor" }, ctx);
    } else if (!row?.extras.includes(Reader.name)) {
      if (!row) await share.setRole({ thing, party, role: "viewer" }, ctx);
      await share.setRoleExtra({ thing, party, extra: Reader.name, on: true }, ctx);
    }
  }
  await reply.answer({ answer: {} }, ctx);
}
