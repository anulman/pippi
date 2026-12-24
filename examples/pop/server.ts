import { defineFacet, plugin } from "@earendil-works/pi-roam/v1";
import { persona } from "./persona.ts";

const Personas = plugin("pippi.host").registry<Record<string, string>, unknown>("personas", { version: 1 });
export default defineFacet((_host, self) => self.contribute(Personas, persona));
