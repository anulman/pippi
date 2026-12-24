import { editor, method, obj, participant, plugin, str } from "@earendil-works/pi-roam/v1";

export const calendar = plugin("test.calendar");
const messages = calendar.messages({ en: { title: "Calendar" } });
const label = messages.message("title");
export const Agenda = calendar.thing("agenda", {
  version: 1, seed: { name: "Calendar", input: {} },
  state: { event: str() },
  methods: { schedule: method(obj({ name: str() })) },
  ticks: {
    write: { label, gives: ["event", "schedule"], atLeast: editor },
    pippiChat: { label, gives: ["schedule"], for: "agents", atLeast: participant },
  },
});
