import { spawn } from 'node:child_process';
import { once } from 'node:events';

export function installedPages(supervisor, registrations) {
  const active = new Map(registrations.map(record => [record.pin.installation.app, record]));
  const pending = new WeakMap();
  const children = new Map();
  return {
    spawn(app, url) {
      const record = active.get(app);
      if (!record) throw Error('Application is not installed');
      const { pin, bundle, receipt } = record;
      const child = spawn(supervisor, ['launch', JSON.stringify(pin), bundle, receipt, url], {
        stdio: ['pipe', 'pipe', 'ignore', 'pipe', 'pipe'],
        env: { HOME: process.env.HOME, TMPDIR: process.env.TMPDIR, PATH: '/usr/bin:/bin' },
      });
      pending.set(child, record);
      children.set(child, record);
      child.once('close', () => children.delete(child));
      return child;
    },
    async verify({ app, child }) {
      const record = pending.get(child);
      if (!record || record !== active.get(app)) return false;
      pending.delete(child);
      const gate = child.stdio[4];
      const [reply] = await once(gate, 'data', { signal: AbortSignal.timeout(10000) });
      return reply.length === 1 && reply[0] === 1 && active.get(app) === record;
    },
    revoke(app) {
      const record = active.get(app);
      active.delete(app);
      for (const [child, owner] of children) {
        if (owner === record) child.stdio[3].destroy();
      }
    },
  };
}
