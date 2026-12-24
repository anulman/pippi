import { WebSocket } from 'ws';
import { createHost, webSocketLink } from '@earendil-works/chord';
import { BACKGROUND_CONTEXT, Me } from '@earendil-works/pi-roam/v1';
import { createReaderHost } from '../../../client/runtime/host.mjs';
import { launchPage } from './launch.mjs';
import { attachPage } from './pipe.mjs';

export async function openSession({ origin, person, token, onError, installation }, ctx) {
  const url = new URL(origin);
  if (url.origin !== origin || !(url.protocol === 'https:' || url.protocol === 'http:' && url.hostname === '127.0.0.1')) {
    throw Error('Invalid Pi origin');
  }
  const socket = new WebSocket(`${origin.replace(/^http/, 'ws')}/chord`, { headers: { authorization: `Bearer ${token}` } });
  const client = createHost({ onError });
  const readers = new Map();
  const revoked = new Set();
  let closing;
  function close() {
    closing ??= Promise.resolve().then(async () => {
      try { await Promise.all([...readers.keys()].map(reader => reader.close())); }
      finally { await client.close(BACKGROUND_CONTEXT); }
    });
    return closing;
  }
  socket.addEventListener('close', () => close().catch(onError), { once: true });
  try {
    client.connect(webSocketLink(socket), { principal: { kind: 'server' } }, ctx);
    await client.load([], ctx);
    const me = await client.get(Me, {}, ctx);
    const identity = await me.me.watch(BACKGROUND_CONTEXT);
    if (closing || identity.value.kind !== 'person' || identity.value.person !== person) throw Error('Wrong account');
    const endSession = () => { void close().catch(onError); };
    identity.start(endSession);
    identity.closed.then(endSession, endSession);
    return {
      async revoke(app) {
        revoked.add(app);
        const closingReaders = [];
        for (const [reader, bound] of readers) {
          if (bound !== app) continue;
          readers.delete(reader);
          closingReaders.push(reader.close());
        }
        installation?.revoke?.(app);
        await Promise.all(closingReaders);
      },
      async scope(assets, app, resolveBindings, context) {
        if (closing) throw Error('Inactive account');
        if (revoked.has(app)) throw Error('Installation revoked');
        const url = assets.url(app);
        const bindings = await resolveBindings(client, context, app);
        if (closing || revoked.has(app)) throw Error('Inactive scope');
        const reader = await createReaderHost({ client, bindings, onError }, context);
        if (closing || revoked.has(app)) { await reader.close(); throw Error('Inactive scope'); }
        readers.set(reader, app);
        function active() {
          if (closing || !readers.has(reader)) throw Error('Inactive scope');
        }
        function attach(pipe) {
          active();
          return attachPage(reader, pipe);
        }
        function launch() {
          active();
          return launchPage(installation, app, url, attach);
        }
        return {
          url,
          ...(installation === undefined ? { attach } : { launch }),
          async close() { readers.delete(reader); await reader.close(); },
        };
      },
      close,
    };
  } catch (error) {
    await close();
    throw error;
  }
}
