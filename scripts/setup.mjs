import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, realpathSync, symlinkSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import manifest from '../package.json' with { type: 'json' };

const { devDependencies, engines } = manifest;
const sdk = '@earendil-works/pi-roam';
const minimum = engines.node.slice(2);
if (process.versions.node.localeCompare(minimum, 'en', { numeric: true }) < 0) {
  throw Error(`Use Node ${minimum} or newer. Found ${process.version} at ${process.execPath}.`);
}

function version(folder) {
  const file = join(folder, 'package.json');
  return existsSync(file) && JSON.parse(readFileSync(file, 'utf8')).version;
}

function link(source, target) {
  if (existsSync(target)) return;
  mkdirSync(dirname(target), { recursive: true });
  symlinkSync(realpathSync(source), target);
}

if (process.argv[2] !== '--check') {
  const runtime = resolve(process.env.PIP_ROAM_RUNTIME || join(homedir(), 'Library/Application Support/Pi/Install/current'));
  const modules = [join(runtime, 'node_modules'), join(runtime, 'pi-roam/node_modules')]
    .find(path => version(join(path, sdk)) === devDependencies[sdk]);
  if (!modules) {
    throw Error(`Expected ${sdk}@${devDependencies[sdk]} in ${runtime}. Set PIP_ROAM_RUNTIME or use the package setup in docs/development.md.`);
  }
  for (const name of [sdk, '@types/node', '@types/react']) {
    link(join(modules, name), join('node_modules', name));
  }
  if (!version('node_modules/typescript')) {
    const tools = resolve('node_modules/.pip-tools');
    execFileSync('npm', ['install', '--prefix', tools, '--no-save', '--no-package-lock', '--ignore-scripts',
      '--no-audit', '--no-fund', `typescript@${devDependencies.typescript}`], { stdio: 'inherit' });
    link(join(tools, 'node_modules/typescript'), 'node_modules/typescript');
  }
  link(resolve('node_modules/typescript/bin/tsc'), 'node_modules/.bin/tsc');
}

for (const name of [sdk, 'typescript']) {
  if (version(join('node_modules', name)) !== devDependencies[name]) {
    throw Error(`Expected ${name}@${devDependencies[name]}. Run npm run setup in a clean checkout. See docs/development.md.`);
  }
}
