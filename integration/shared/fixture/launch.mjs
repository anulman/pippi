import { once } from 'node:events';

export async function launchPage(installation, app, url, attach) {
  const child = installation.spawn(app, url);
  await once(child, 'spawn');
  const pipe = child.stdio[3];
  const pending = new AbortController();
  const signal = AbortSignal.any([pending.signal, AbortSignal.timeout(15000)]);
  try {
    const verified = await Promise.race([
      Promise.resolve().then(() => installation.verify({ app, child })),
      once(child, 'exit', { signal }),
      once(pipe, 'close', { signal }),
    ]);
    if (verified !== true || child.exitCode !== null || child.signalCode !== null || pipe.destroyed) {
      throw Error('Installation denied');
    }
    attach(pipe);
    return child;
  } catch (error) {
    pipe?.destroy();
    child.kill('SIGKILL');
    throw error;
  } finally {
    pending.abort();
  }
}
