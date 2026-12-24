import { allow, constant, deny, forbidden, defineFacet } from "@earendil-works/pi-roam/v1";
import { switchesValue } from "@earendil-works/pi-roam/v1/harness";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import { ChatAccess } from "./chat-access.ts";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { WidgetEditing } from "./chat.ts";
import { chatAccess, editWidget } from "./access.ts";
import { serveChat } from "./chat-server.ts";
import { pippiHost, PipTools, switches } from "./plugin.ts";

const settings = pippiHost.thingValue(PipTools, "switches", {
  ...switchesValue(switches),
  version: 3,
  migrate(old, from) {
    if (!Array.isArray(old) || !old.every(name => typeof name === "string")) throw new Error("Invalid Pippi tool settings");
    const disabled = from === 1 && old.includes("propose") ? [...old, "widget"] : old;
    return disabled.includes("widget") ? [...disabled, "custom"] : disabled;
  },
});

export default defineFacet(host => {
  host.serve(ChatAccess, () => ({ decide: ({ session, thing }, ctx) => chatAccess(session, thing, ctx) }));
  serveToolSwitches(host, PipTools, switches, settings);
  serveChat(host);
  host.serve(WidgetEditing, (_params, principal, _admitted, self) => {
    if (principal.kind !== "worker") throw forbidden("A session is required");
    const runtime = self.registry(ServerRuntime);
    return { apply: (action, ctx) => runtime.value.host.root(root => editWidget(principal.session, action, root, ctx), ctx) };
  }, {
    admit: (_params, principal) => constant(principal.kind === "worker" ? allow({}) : deny("A session is required")),
  });
});
