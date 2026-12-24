import {
  arr, bool, int, ThingId, map, method, nul, obj, oneOf, opt, Server, SessionId, type Static, str, union, VIEW_ID_PATTERN, whileFollowed, WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { pippiHost } from "./plugin.ts";

export const Assistant = str({ min: 1, max: 128, pattern: "^[^\\s\\p{Cc}][^\\p{Cc}]*$" });
export type Assistant = Static<typeof Assistant>;
export const ChatPolicy = oneOf("auto", "ask", "off");
export type ChatPolicy = Static<typeof ChatPolicy>;
export const ChatRow = obj({ id: SessionId, title: str(), origin: union([str(), nul()]), archived: bool() });
export type ChatRow = Static<typeof ChatRow>;

const endpoint = { version: 1, params: {}, hostAddress: () => Server(), admission: obj({}) };
export const Chat = pippiHost.remote("chat", {
  ...endpoint,
  params: { app: str({ max: 256 }) },
  state: {
    sessions: whileFollowed(arr(ChatRow)),
    projects: whileFollowed(arr(obj({ id: WorkspaceId, name: str() }))),
    supported: whileFollowed(arr(str())),
    members: whileFollowed(arr(str())),
    policies: whileFollowed(map(ChatPolicy)),
    canManage: bool(),
  },
  methods: {
    create: method(union([obj({ main: opt(Assistant) }), obj({ project: WorkspaceId })]), obj({ id: SessionId })),
    membership: method(obj({ app: str({ pattern: VIEW_ID_PATTERN }), installed: bool(), policy: opt(ChatPolicy) })),
  },
});

export const ChatContext = pippiHost.remote("chat-context", {
  ...endpoint,
  state: { origin: union([str(), nul()]), main: union([Assistant, nul()]), persona: union([str(), nul()]) },
});

export const widgetPrefix = `${pippiHost.name}.widget-`;

export function widgetApp(thing: ThingId) {
  return pippiHost.app(`widget-${thing}`);
}

export function widgetID(id: string): ThingId | undefined {
  if (!id.startsWith(widgetPrefix)) return;
  const match = /^([a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})$/.exec(id.slice(widgetPrefix.length));
  return match?.[1] as ThingId | undefined;
}

export const WidgetAction = union([
  obj({ op: oneOf("list") }),
  obj({ op: oneOf("read"), widget: ThingId }),
  obj({ op: oneOf("edit"), widget: ThingId, edits: arr(obj({ old: str({ min: 1 }), new: str() }), { min: 1 }) }),
]);
export const WidgetResult = obj({
  apps: opt(arr(obj({ widget: ThingId, name: str() }))),
  html: opt(str()), version: opt(int()),
});
export const WidgetEditing = pippiHost.remote("widget-editing", {
  ...endpoint,
  methods: { apply: method(WidgetAction, WidgetResult) },
});
