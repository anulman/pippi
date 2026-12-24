import { plugin } from "@earendil-works/pi-roam/v1";

export const engineering = plugin("demo.engineering");

export const relayScope = { id: engineering.app("app"), async bindings() { return []; } };
export const pippiHost = plugin("pippi.host");
export const AppScopes = pippiHost.registry<readonly (typeof relayScope)[], unknown>("app-scopes", { version: 1 });
