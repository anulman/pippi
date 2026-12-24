import { method, obj, oneOf, plugin, SessionId, ThingId } from "@earendil-works/pi-roam/v1";

export const ChatAccess = plugin("pippi.host").local("chat-access", {
  version: 1,
  params: {},
  members: { decide: method(obj({ session: SessionId, thing: ThingId }), oneOf("auto", "ask", "off")) },
});
