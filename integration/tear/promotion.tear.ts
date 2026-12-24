import { choice, expect, host, test } from '@anomaly/tear/mbt';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

type Action = { install: 'Meals' | 'Renamed' | 'Invalid' };
type Snapshot = { name: string | null, count: number, rejected: boolean };
type Install = { root: string, pip: string, input: string, rejected: boolean };
const parent = process.env.PIP_PARENT ?? '';
if (!parent) throw new Error('Set PIP_PARENT to a lab parent bundle');
const run = (file: string, ...args: string[]) => execFileSync(file, args, { timeout: 5000, stdio: 'pipe' });

const installer = host<Install, Action, void, Snapshot>({
  open() {
    const root = mkdtempSync(join(tmpdir(), 'pip-tear-'));
    try {
      const copy = join(root, 'Operator.app');
      const pip = join(copy, 'Contents/MacOS/Pip');
      const input = join(root, 'input.json');
      run('ditto', parent, copy);
      writeFileSync(input, '[]');
      run(pip, '--compose', input);
      return { root, pip, input, rejected: false };
    } catch (error) {
      rmSync(root, { recursive: true, force: true });
      throw error;
    }
  },
  act(app, { install }) {
    const id = install === 'Invalid' ? 'invalid?id' : 'lab.meals.app';
    writeFileSync(app.input, JSON.stringify({ kind: 'pi-roam.app', version: 1, id, title: install }));
    try {
      run(app.pip, '--install-roam', app.input, '8181');
      app.rejected = false;
    } catch (error) {
      if (!(error instanceof Error && 'status' in error && error.status === 1)) throw error;
      app.rejected = true;
    }
  },
  observe({ root, rejected }) {
    const apps = JSON.parse(readFileSync(join(root, 'Apps/catalog.json'), 'utf8'));
    if (apps.length) run('codesign', '--verify', '--strict', join(root, 'Apps', `${apps[0].name}.app`));
    return { count: apps.length, name: apps[0]?.name ?? null, rejected };
  },
  close({ root }) { rmSync(root, { recursive: true, force: true }); },
});

export default test<Action, { name: string | null, rejected: boolean }, { installer: typeof installer }>({
  id: 'promotion', maxSteps: 4, hosts: { installer },
  state: () => ({ name: null, rejected: false }),
  choices: () => [choice({ install: 'Meals' }), choice({ install: 'Renamed' }), choice({ install: 'Invalid' })],
  act(w, action) {
    w.hosts.installer.send(action);
    w.state.rejected = action.install === 'Invalid';
    if (!w.state.rejected) w.state.name ??= action.install;
  },
  check(w) {
    w.collect(`${w.state.name ?? 'empty'}:${w.state.rejected ? 'rejected' : 'ok'}`);
    expect(w.snapshots.installer.name, 'original name').toEqual(w.state.name);
    expect(w.snapshots.installer.count, 'unique installation').toEqual(w.state.name ? 1 : 0);
    expect(w.snapshots.installer.rejected, 'invalid input').toEqual(w.state.rejected);
  },
});
