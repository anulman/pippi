import assert from "node:assert/strict";
import manifest from '../plugins/pippi/plugin.json' with { type: 'json' };
import { pippiHost } from '../plugins/pippi/plugin.ts';
import { execFileSync } from "node:child_process";

const report = JSON.parse(execFileSync("npm", ["pack", "--offline", "--dry-run", "--ignore-scripts", "--json"], {
  cwd: new URL("../plugins/pippi/", import.meta.url), timeout: 15000, encoding: "utf8",
}));
const [plugin] = Object.values(report);
assert.equal(plugin.name, manifest.name);
assert.equal(pippiHost.name, manifest.name);
const files = plugin.files.map(file => file.path).sort();
console.log(plugin.name, plugin.unpackedSize, "unpacked bytes", files);
assert.deepEqual(files, ["README.md", "access.ts", "chat-access.ts", "chat-server.ts", "chat.module.css", "chat.ts", "discovery.ts", "launch.ts", "package.json", "place.tsx", "plugin.json", "plugin.ts", "server.ts", "web.tsx", "worker.ts"]);
const rootBytesAtB5ece65c = 86_303;
assert.ok(plugin.unpackedSize <= rootBytesAtB5ece65c, "plugin exceeds the original root package");
