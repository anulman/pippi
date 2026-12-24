import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const lab = mkdtempSync(join(tmpdir(), 'pippi-launcher-'));
const runtime = process.env.PIP_ROAM_RUNTIME;
const cli = runtime ? join(runtime, 'node/bin/node') : 'pi-roam';
const args = runtime ? [join(runtime, 'pi-roam/node_modules/@earendil-works/pi-roam/dist/pi-roam.js')] : [];
const pi = (...command) => execFileSync(cli, [...args, ...command, '--dir', join(lab, 'profile')], {
  env: { HOME: lab, TMPDIR: lab, PATH: process.env.PATH }, timeout: 20000, encoding: 'utf8',
});
const swift = (...command) => execFileSync('swift', [...command, '--package-path', join(root, 'integration/launcher'),
  '--scratch-path', join(lab, 'build')], { stdio: 'inherit', timeout: 60000, env: { ...process.env, PIP_TEST_DIR: lab } });
try {
  swift('build', '--build-tests');
  const stage = join(lab, 'plugin');
  mkdirSync(stage);
  const [file] = execFileSync('npm', ['pack', '--silent', '--offline', '--ignore-scripts', '--pack-destination', lab],
    { cwd: join(root, 'plugins/pippi'), timeout: 15000, encoding: 'utf8' }).trim().split('\n');
  execFileSync('tar', ['-xzf', join(lab, file), '--strip-components=1', '-C', stage], { timeout: 5000 });
  try {
    const start = pi('start', '--port', '0').match(/http:\/\/127\.0\.0\.1:\d+\S*/)?.[0];
    if (!start) throw new Error('No local sign-in URL from the disposable Pi');
    pi('plugin', 'install', stage, '--yes');
    writeFileSync(join(lab, 'start.url'), start, { mode: 0o600 });
    swift('test', '--skip-build');
  } finally {
    pi('stop', '--wait', '3');
  }
} finally {
  rmSync(lab, { recursive: true, force: true });
}
