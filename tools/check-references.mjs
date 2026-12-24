import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const lab = mkdtempSync(join(tmpdir(), "pip-contract-"));
const run = (file, ...args) => execFileSync(file, args, { timeout: 20000, stdio: "pipe" });
try {
  const parent = join(lab, "Pip.app");
  const pip = join(parent, "Contents/MacOS/Pip");
  const empty = join(lab, "empty.json");
  const contracts = join(import.meta.dirname, "../contracts");
  run("ditto", process.argv[2], parent);
  writeFileSync(empty, "[]");
  run(pip, "--compose", empty);
  run(pip, "--install-roam", join(contracts, "planner.v1.json"), "9999");
  const catalog = () => JSON.parse(readFileSync(join(lab, "Apps/catalog.json"), "utf8"));
  const before = catalog();
  assert.equal(before[0].id, "lab.planner.app");
  assert.throws(() => run(pip, "--install-roam", join(contracts, "invalid.v1.json"), "9999"), { status: 1 });
  assert.deepEqual(catalog(), before);
} finally {
  rmSync(lab, { recursive: true, force: true });
}
