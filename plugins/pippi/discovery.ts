import type { Contract, Ctx, FacetHost, PiRoamPrincipal, RegistryTable, TableItem } from "@earendil-works/pi-roam/v1";
import { pippiHost } from "./plugin.ts";

type AppScope = {
  id: string;
  bindings(ctx: Ctx<PiRoamPrincipal>, person: string): Promise<readonly {
    type: Contract;
    params: object;
    admission?: object;
    read: readonly string[];
    allow?: readonly string[];
  }[]>;
};
type Scopes = RegistryTable<readonly AppScope[]>;
export const AppScopes = pippiHost.registry<readonly AppScope[], Scopes>("app-scopes", { version: 1 });

export function serveAppScopes(host: FacetHost<PiRoamPrincipal>) {
  host.serve(AppScopes, { compose: table => table });
}

export function discoverApps(
  apps: ReadonlyMap<string, TableItem<{ listed: boolean }>> | undefined, scopes: Scopes | undefined,
) {
  const policies = new Map<string, AppScope>();
  const seen = new Set<string>();
  for (const { plugin, value } of scopes ?? []) {
    if (!Array.isArray(value)) continue;
    for (const scope of value) {
      const id = scope?.id;
      const app = apps?.get(id);
      if (!app?.value.listed || app.plugin !== plugin) continue;
      if (seen.has(id) || typeof scope.bindings !== "function") policies.delete(id);
      else policies.set(id, scope);
      seen.add(id);
    }
  }
  return policies;
}
