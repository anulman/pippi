// Exercise the actual TS → Swift boundary, using a local HTTP fixture instead of a signed-in Pi.
import assert from "node:assert/strict";
import { run } from "./verify.ts";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { appReference } from "../plugins/pippi/launch.ts";

const lab = await mkdtemp(join(tmpdir(), "pip-promote-"));
const parent = join(lab, "Pip.app");
const pip = join(parent, "Contents/MacOS/Pip");
const ref = join(lab, "export.pippi.json");
const app = appReference({ id: "lab.meals.app", listed: true }, "Meal Planning");
const routes: string[] = [];
const server = createServer((request, response) => {
  if (request.url?.startsWith("/?app=")) routes.push(request.url);
  response.writeHead(200, { "Content-Type": "text/html", "Cache-Control": "no-store" });
  response.end(`<title>${app.title}</title>`);
});
try {
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const port = String(address.port);
  await run("ditto", [process.argv[2], parent]);
  await run(pip, ["--compose"]);
  await writeFile(ref, JSON.stringify(app));
  await run(pip, ["--install-roam", ref, port]);
  await writeFile(ref, JSON.stringify({ ...app, title: "Renamed" }));
  await run(pip, ["--install-roam", ref, port]);
  const catalog = () => readFile(join(lab, "Apps/catalog.json"), "utf8");
  const before = await catalog();
  await writeFile(ref, JSON.stringify({ ...app, id: "bad?view=other" }));
  await assert.rejects(run(pip, ["--install-roam", ref, port]), { code: 1 });
  assert.equal(await catalog(), before);
  assert.deepEqual((await readdir(join(lab, "Apps"))).filter(name => name.endsWith(".app")).sort(),
    ["Coding.app", "Meal Planning.app", "Notes.app"]);
  const leaf = join(lab, "Apps", `${app.title}.app`);
  for (const bundle of [parent, leaf, join(lab, "Apps/Coding.app"), join(lab, "Apps/Notes.app")]) {
    await run("codesign", ["--verify", "--strict", bundle]);
  }
  const loader = join(leaf, "Contents/MacOS/PippiLoader");
  const { stdout } = await run(loader, ["--smoke"]);
  assert.deepEqual([...new Set(routes)], [`/?app=${app.id}`]);
  console.log(stdout.trim(), routes);
} finally {
  server.close();
  server.closeAllConnections();
  await rm(lab, { recursive: true, force: true });
}
