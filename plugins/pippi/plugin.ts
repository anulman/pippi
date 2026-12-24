import { agentTool, bool, obj, plugin } from "@earendil-works/pi-roam/v1";
import { switchSchemas, toolSwitches } from "@earendil-works/pi-roam/v1/harness";

export const pippiHost = plugin("pippi.host");
export const PipApp = pippiHost.app("app");
const PipToolsV1 = pippiHost.thing("tools", toolSwitches(["propose"], "Pippi"));
const v2 = switchSchemas(["propose", "widget"] as const);
const PipToolsV2 = PipToolsV1.evolve(
  e => e.state("disabled", v2.Disabled).method("switchTool", obj({ tool: v2.Tool, on: bool() }), v2.Disabled),
  { input: obj({ disabled: v2.Disabled }) },
);
export const switches = ["propose", "widget", "custom"] as const;
const { Tool, Disabled } = switchSchemas(switches);
export const PipTools = PipToolsV2.evolve(
  e => e.state("disabled", Disabled).method("switchTool", obj({ tool: Tool, on: bool() }), Disabled),
  { input: obj({ disabled: Disabled }) },
);
export const propose = agentTool(PipTools.name, "propose");
export const proposeWidget = agentTool(PipTools.name, "widget");
