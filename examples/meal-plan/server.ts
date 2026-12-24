import { allow, constant, defineFacet, deny, forbidden, idOf, invalid, type Ctx, type PiRoamPrincipal, type SessionId, type Static, type ThingId, PI_WORKSPACE, Request, withTicks } from "@earendil-works/pi-roam/v1";
import { callerOfPrincipal, givesTo, OneThing, ServerRuntime, serveRequestTypes, thingServer } from "@earendil-works/pi-roam/v1/server";
import { AccessRequest, Consent, type Create, type Update, type Edit, listLimit, messages, Week, WeekLink, WeekState } from "./contract.ts";
import { ChatAccess, chatProvider } from "./chat-access.ts";
import { meals } from "./plugin.ts";

function chatPolicy(runtime: ServerRuntime, session: SessionId, thing: ThingId, ctx: Ctx<PiRoamPrincipal>) {
  if (!runtime.plugins.rows().all.some(row => row.manifest?.name === chatProvider.name)) return "ask" as const;
  return runtime.host.root(async root => (await root.get(ChatAccess, {})).decide({ session, thing }, root), ctx);
}

const storedWeek = meals.thingValue(Week, "board", { version: 1, schema: WeekState, empty: { plan: null } });

function apply(plan: NonNullable<WeekState["plan"]>, edits: Edit[]): WeekState {
  const { menu, shopping } = plan;
  for (const edit of edits) {
    if (edit.kind === "meal") {
      const current = menu.find(row => row.day === edit.day);
      const dinner = edit.dinner.trim();
      const was = current?.dinner ?? "";
      if (dinner === was) continue;
      if (edit.previous !== undefined && edit.previous !== was) {
        throw invalid("args", "Dinner changed", { message: messages.message("changed") });
      }
      if (current) current.dinner = dinner;
      else menu.push({ day: edit.day, dinner });
      continue;
    }
    const item = edit.item.trim();
    const index = shopping.findIndex(row => row.item.toLowerCase() === item.toLowerCase());
    if (edit.kind === "add" && index === -1) {
      if (shopping.length === listLimit) throw invalid("args", "List full", { message: messages.message("full") });
      shopping.push({ item, checked: false });
    } else if (edit.kind === "check" && index !== -1) shopping[index].checked = edit.checked;
    else if (edit.kind === "remove" && index !== -1) shopping.splice(index, 1);
  }
  return { plan: { menu: menu.filter(row => row.dinner), shopping } };
}

export default defineFacet((host, self) => {
  serveRequestTypes(self, [AccessRequest]);
  host.serve(Consent, (_params, principal, _admitted, self) => {
    const runtime = self.registry(ServerRuntime);
    const seed = self.get(OneThing, { kind: Week.name });
    return {
      check: async ({ request }, ctx) => {
        const reply = request && withTicks(await ctx.get(Request, { request }), "view", "respond");
        const view = reply ? await reply.read({}, ctx) : undefined;
        const session = principal.kind === "worker" ? principal.session :
          view?.canAnswer && view.type === AccessRequest.name ? view.conversation?.session : undefined;
        const thing = seed.thing.value;
        if (!session || !thing) throw forbidden("Meal Plan request unavailable");
        const policy = await chatPolicy(runtime.value, session, thing, ctx);
        if (policy === "off") throw forbidden("Chat access disabled");
        return null;
      },
    };
  }, {
    admit: (_params, principal) => constant(principal.kind === "person" || principal.kind === "worker"
      ? allow({}) : deny("Meal Plan is for people and sessions.")),
  });
  host.serve(WeekLink, (_params, principal, _admitted, self) => {
    const workspace = principal.kind === "worker" ? principal.session : PI_WORKSPACE;
    const answers = givesTo(self, workspace, callerOfPrincipal(principal));
    const seed = self.get(OneThing, { kind: Week.name });
    return {
      thing: self.derive([seed.thing, answers], ([thing, granted]) => {
        const answer = granted[thing];
        if (!answer?.ticks.includes("read") && !answer?.ticks.includes("pippiChat")) return null;
        return idOf(Week, { thing, kind: answer.kind }) ?? null;
      }),
    };
  }, {
    admit: (_params, principal) => constant(principal.kind === "person" || principal.kind === "worker"
      ? allow({}) : deny("Meal Plan is for people and sessions.")),
  });
  thingServer(host, Week, {
    values: [storedWeek],
    implement: ({ self, thing, workspace, caller }) => {
      const board = storedWeek.at(self, thing);
      const runtime = self.registry(ServerRuntime);
      type Context = Ctx<PiRoamPrincipal>;
      const policy = async (_args: object, ctx: Context) => {
        if (caller.kind !== "agent" || caller.session !== workspace) throw forbidden("Invalid chat");
        return chatPolicy(runtime.value, caller.session, thing, ctx);
      };
      const create = ({ menu = [], shopping = [] }: Static<typeof Create>, ctx: Context) => board.update(state => {
        if (state.plan) return state;
        return apply({ menu: [], shopping: [] }, [
          ...menu.map(row => ({ kind: "meal" as const, ...row })),
          ...shopping.map(item => ({ kind: "add" as const, item })),
        ]);
      }, ctx);
      const update = ({ edits }: Static<typeof Update>, ctx: Context) => board.update(({ plan }) => {
        if (!plan) throw invalid("args", "Create the week first", { message: messages.message("missing") });
        return apply(plan, edits);
      }, ctx);
      return {
        week: () => board.value, create, update, policy,
        chat: async (operation, ctx) => {
          if (await policy({}, ctx) !== "auto") throw forbidden("Chat access not granted");
          if (operation.op === "create") await create(operation.input, ctx);
          if (operation.op === "update") await update(operation.input, ctx);
          return board.value.value;
        },
      };
    },
  });
});
