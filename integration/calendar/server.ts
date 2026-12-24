import { defineFacet, forbidden, str } from "@earendil-works/pi-roam/v1";
import { ServerRuntime, thingServer } from "@earendil-works/pi-roam/v1/server";
import { ChatAccess } from "./chat-access.ts";
import { Agenda, calendar } from "./plugin.ts";

const events = calendar.thingValue(Agenda, "events", { version: 1, schema: str(), empty: "" });
export default defineFacet(host => {
  thingServer(host, Agenda, {
    values: [events],
    implement: ({ self, caller, thing, workspace }) => {
      const event = events.at(self, thing);
      const runtime = self.registry(ServerRuntime);
      return {
        event: () => event.value,
        schedule: async ({ name }, ctx) => {
          if (caller.kind === "agent") {
            const policy = await runtime.value.host.root(async root =>
              (await root.get(ChatAccess, {})).decide({ session: caller.session, thing }, root), ctx);
            if (caller.session !== workspace || policy !== "auto") throw forbidden("Calendar access denied");
          }
          await event.update(() => name, ctx);
          return null;
        },
      };
    },
  });
});
