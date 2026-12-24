import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { run } from '../integration/verify.ts';

const parent = resolve(process.argv[2]);
const contents = join(parent, 'Contents');
await run('codesign', ['--verify', '--deep', '--strict', parent]);
const resources = (await readdir(join(contents, 'Resources'))).sort();
const expected = ['Client', 'Pip.icns', 'Pippi', 'connect.html'];
const host = process.env.PIP_HOST ?? join(import.meta.dirname, '../macos/distribution.json');
const distribution = JSON.parse(await readFile(host, 'utf8'));
if (distribution.connection === 'local' && distribution.rootPlugin) {
  expected.push('Root');
  assert.deepEqual((await readdir(join(contents, 'Resources/Root'))).sort(), ['README.md', 'package.json', 'persona.ts', 'plugin.json', 'plugin.ts', 'server.ts']);
}
if (distribution.connection === 'local' && distribution.pluginUpgrades?.length) {
  expected.push('Upgrades');
  const root = join(contents, 'Resources/Upgrades');
  const entries: string[] = [];
  for (const { source, files, stock } of distribution.pluginUpgrades) {
    const name = basename(source);
    entries.push(name, `${name}.stock`);
    assert.equal(await readFile(join(root, `${name}.stock`), 'utf8'), stock);
    assert.deepEqual((await readdir(join(root, name))).sort(), [...files].sort());
  }
  assert.deepEqual((await readdir(root)).sort(), entries.sort());
}
assert.deepEqual(resources, expected.sort());
assert.deepEqual((await readdir(join(contents, 'Resources/Pippi'))).sort(),
  ['access.ts', 'chat-access.ts', 'chat-server.ts', 'chat.module.css', 'chat.ts', 'discovery.ts', 'launch.ts', 'package.json', 'place.tsx', 'plugin.json', 'plugin.ts', 'server.ts', 'web.tsx', 'worker.ts']);
for (const binary of ['MacOS/Pip', 'Frameworks/PippiKit.framework/PippiKit', 'Helpers/PippiLoader']) {
  const { stdout } = await run('strings', [join(contents, binary)]);
  assert.doesNotMatch(stdout, /--test-routing|--smoke|--inspect|--compose|--install-roam|PIP_TEST_OWNER|contexts\.json|LOCAL DEMO/);
}
const root = await mkdtemp(join(tmpdir(), 'pip-clean-'));
try {
  const test = join(root, 'first-run');
  const mac = join(import.meta.dirname, '../macos');
  const sources = ['Pippi/AppShimRegistry', 'Pippi/Router', 'Pippi/DeviceStore', 'Pippi/AppIcon', 'Pippi/InstallationIndex',
    'Loader/Trust', 'Host/PippiManifest', 'Host/PiEndpoint', 'Host/PiAccount', 'Host/AppLink', 'Host/SessionBindings', 'Pip/DeviceBridge', 'Pip/LocalPi',
    'SharedClient/HostedPage', 'SharedClient/PageReader', 'SharedClient/SharedPageBridge', 'InstallationTrust/Issuer', 'InstallationTrust/Receipt', 'InstallationTrust/Launch', 'Pip/AppAssets', 'PippiKit/Chat', 'Pip/InstalledApps', 'Pip/PipHost', 'Pip/ConnectionPage', 'Tests/FirstRun'];
  await run('swiftc', [...sources.map(source => join(mac, `${source}.swift`)), '-o', test]);
  const image = resolve(process.argv[3] ?? 'dist/first-run.png');
  await run(test, [parent, image]);
  console.log('Clean parent, empty installation, first-run view:', image);
} finally {
  await rm(root, { recursive: true, force: true });
}
