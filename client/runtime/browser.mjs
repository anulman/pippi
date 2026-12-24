import {
  BACKGROUND_CONTEXT, LocaleChoice, memoryLinkPair, PI_WORKSPACE, WebScripts, withAbortSignal, withCancel, Workspace,
} from '@earendil-works/pi-roam/v1';
import { contractBinding } from './binding.mjs';
import { createReaderHost } from './host.mjs';
import { openChat } from './chat.mjs';
import { widgetID } from './widget-id.mjs';
import { widgetBindings } from './widgets.mjs';

const language = contractBinding({ type: LocaleChoice, params: {}, read: ['pick'] });
const scripts = contractBinding({ type: WebScripts, params: {}, read: ['scripts'] });

async function bindingsFor({ client, person, policies }, app, context) {
  const thing = widgetID(app);
  if (thing) return client.root(ctx => widgetBindings(ctx, person, app, thing), context);
  const scope = policies.get(app);
  if (!scope || scope.id !== app) throw Error('Unsupported installed app');
  const proposed = await client.root(ctx => scope.bindings(ctx, person), context);
  const owner = app.slice(0, app.lastIndexOf('.'));
  const bindings = [language];
  for (const { type, params, admission, read, allow } of proposed) {
    if (type === Workspace) {
      if (params.workspace !== PI_WORKSPACE || read.length !== 1 || read[0] !== 'info' || allow?.length) {
        throw Error('Workspace is identity-only');
      }
      bindings.push({ type, params, admission });
    } else {
      if (type.name.slice(0, type.name.lastIndexOf('.')) !== owner) throw Error('Foreign app contract');
      bindings.push(contractBinding({ type, params, admission, read, allow }));
    }
  }
  return bindings;
}

const pipes = new Map();
const maxFrame = 1048576;
let account;

async function post(message) {
  await window.webkit.messageHandlers.pippiPipe.postMessage(message);
}

function close(key) {
  const pipe = pipes.get(key);
  if (!pipe) return;
  closeChat(pipe);
  pipes.delete(key);
  pipe.check?.cancel();
  pipe.cancel();
  pipe.page.close();
  void pipe.reader?.close().catch(() => {});
  void post({ key }).catch(() => {});
}

async function refresh(key, pipe) {
  pipe.check?.cancel();
  const check = withCancel(withAbortSignal(AbortSignal.timeout(15000), BACKGROUND_CONTEXT));
  pipe.check = check;
  if (!pipe.queue) {
    pipe.queue = [];
    pipe.queued = 0;
  }
  try {
    const bindings = await bindingsFor(account, pipe.app, check.context);
    if (pipe.check !== check || pipes.get(key) !== pipe) return;
    if (check.context.abortSignal.aborted || pipe.projection !== JSON.stringify(bindings)) return close(key);
    pipe.check = undefined;
    const queue = pipe.queue;
    pipe.queue = undefined;
    for (const send of queue) send();
  } catch {
    if (pipe.check === check && pipes.get(key) === pipe) close(key);
  } finally {
    check.cancel();
  }
}

function bind(client, person, sessions, Chat, policies, chatSDK) {
  if (account && account.client === client && account.person === person && account.Chat === Chat) {
    const prior = account.policies;
    account.policies = policies;
    account.chatSDK = chatSDK;
    const checks = [];
    for (const [key, pipe] of pipes) {
      if (prior.get(pipe.app) === policies.get(pipe.app) || widgetID(pipe.app)) continue;
      if (!policies.has(pipe.app) || !pipe.reader) close(key);
      else checks.push(refresh(key, pipe));
    }
    return Promise.all(checks);
  }
  for (const key of pipes.keys()) close(key);
  if (account) closeChat(account);
  account = client && person ? { client, person, sessions, Chat, policies, chatSDK, app: '' } : undefined;
}

async function open(key, app) {
  if (!account || pipes.has(key)) throw Error('Host unavailable');
  const { client } = account;
  const [page, host] = memoryLinkPair();
  const { context, cancel } = withCancel(withAbortSignal(AbortSignal.timeout(15000), BACKGROUND_CONTEXT));
  const pipe = { app, page, cancel };
  pipes.set(key, pipe);
  const stop = () => { if (pipes.get(key) === pipe) close(key); };
  try {
    const bindings = await bindingsFor(account, app, context);
    if (!widgetID(app)) pipe.projection = JSON.stringify(bindings);
    bindings.push(scripts);
    const reader = await createReaderHost({ client, bindings, onError(error) {
      if (error.kind !== 'unbound_long') stop();
    } }, context);
    if (context.abortSignal.aborted) {
      await reader.close();
      throw Error('App closed');
    }
    pipe.reader = reader;
    let pending = 0;
    page.onClose(stop);
    page.onMessage(bytes => {
      pending += bytes.length;
      if (bytes.length > maxFrame || pending > 8 * maxFrame) return stop();
      forward(key, pipe, bytes, () => {
        void post({ key, data: bytes.toBase64() }).then(() => { pending -= bytes.length; }, stop);
      });
    });
    reader.accept(host);
  } catch (error) {
    stop();
    throw error;
  }
}

function forward(key, pipe, bytes, send) {
  if (!pipe.queue) return send();
  pipe.queued += bytes.length;
  if (pipe.queued > 8 * maxFrame || pipe.queue.length >= 1024) return close(key);
  pipe.queue.push(send);
}

function receive(key, data) {
  const pipe = pipes.get(key);
  if (!pipe) return;
  if (typeof data !== 'string' || data.length > 1400000) return close(key);
  try {
    const bytes = Uint8Array.fromBase64(data);
    if (bytes.length > maxFrame || bytes.toBase64() !== data) return close(key);
    forward(key, pipe, bytes, () => pipe.page.send(bytes));
  } catch {
    close(key);
  }
}

export { bind, open, receive, close };

function closeChat(owner) {
  const chat = owner.chat;
  owner.chat = undefined;
  chat?.cancel();
}

export async function chat(key, action) {
  const owner = key === 'root' ? account : pipes.get(key);
  if (!owner || !account) return;
  if (action.op === 'close') return closeChat(owner);
  if (action.op !== 'open') {
    const receive = await owner.chat?.view;
    return receive?.(action);
  }
  if (owner.chat) return;
  const session = withCancel(BACKGROUND_CONTEXT);
  owner.chat = session;
  const encoder = new TextEncoder();
  function publish(state) {
    if (owner.chat !== session) return;
    const encode = value => encoder.encode(JSON.stringify(value));
    let bytes = encode(state);
    if (bytes.length > maxFrame) {
      bytes = encode({ rows: [], error: 'History too large. Open this chat in Pi.' });
    }
    void post({ key, chat: bytes.toBase64() }).catch(() => {
      if (owner.chat === session) closeChat(owner);
    });
  }
  try {
    const { client, sessions, Chat } = account;
    function frame(stream, bytes) {
      const packet = new Uint8Array(37 + bytes.length);
      encoder.encodeInto(`@${stream}`, packet);
      packet.set(bytes, 37);
      return post({ key, chat: packet.toBase64() });
    }
    session.view = openChat(client, sessions, owner.app, publish, session, Chat,
      { person: account.person, extras: account.chatSDK, frame });
    await session.view;
  } catch {
    publish({ rows: [], error: 'Chat unavailable' });
    if (owner.chat === session) closeChat(owner);
  }
}

export function artwork(image) {
  if (!image?.naturalWidth || !image.naturalHeight) return;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const scale = 256 / Math.max(image.naturalWidth, image.naturalHeight);
  const w = image.naturalWidth * scale, h = image.naturalHeight * scale;
  try {
    ctx.drawImage(image, (256 - w) / 2, (256 - h) / 2, w, h);
    const pixels = ctx.getImageData(0, 0, 256, 256).data;
    if (pixels.some((v, i) => i % 4 === 3 && v)) return new Uint8Array(pixels.buffer).toBase64();
  } catch (error) {
    if (!(error instanceof DOMException)) throw error;
  }
}
