import { choice, expect, host, test } from '@anomaly/tear/mbt';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

type Action = { user: 0 | 1, operation: 'install' | 'remove' | 'read' };
type State = [boolean, boolean];
const parent = process.env.PIP_PARENT;
const step = process.env.PIP_STORE_STEP;
if (!step || !parent) throw new Error('Use tools/check-profiles.sh --tear');
const device = host<{ root: string, installed: State }, Action, void, State>({
  open: () => ({ root: mkdtempSync(join(tmpdir(), 'pip-accounts-')), installed: [false, false] }),
  act(device, { user, operation }) {
    const output = execFileSync(step, [parent, device.root, String(user), operation], {
      encoding: 'utf8', timeout: 15000, stdio: 'pipe',
    });
    device.installed = JSON.parse(output);
  },
  observe: device => device.installed,
  close: device => rmSync(device.root, { recursive: true, force: true }),
});

export default test<Action, State, { device: typeof device }>({
  id: 'profiles', hosts: { device }, maxSteps: 6,
  state: () => [false, false],
  choices: () => ([0, 1] as const).flatMap(user => [
    choice({ user, operation: 'install' }, 2), choice({ user, operation: 'remove' }), choice({ user, operation: 'read' }),
  ]),
  act(w, action) {
    w.hosts.device.send(action);
    if (action.operation !== 'read') w.state[action.user] = action.operation === 'install';
  },
  check(w) {
    w.collect(w.state.map(Number).join(''));
    expect(w.snapshots.device, 'per-account app membership').toEqual([w.state[0], w.state[1]]);
  },
});
