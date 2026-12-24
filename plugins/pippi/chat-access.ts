import { method, obj, oneOf, SessionId, ThingId } from "@earendil-works/pi-roam/v1";
import { pippiHost } from "./plugin.ts";

export const ChatAccess = pippiHost.local("chat-access", {
  version: 1,
  params: {},
  members: { decide: method(obj({ session: SessionId, thing: ThingId }), oneOf("auto", "ask", "off")) },
});
