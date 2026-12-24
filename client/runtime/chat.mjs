import { Workspace, untilAborted, uuidv7, withCancel } from '@earendil-works/pi-roam/v1';
import { chatHost } from './chat-host.mjs';

const creating = Symbol('creating');
const unavailable = 'Chat unavailable';
const maxFrame = 1048576;

async function follow(source, context, update, failed) {
  const watch = await source.watch(context);
  context.abortSignal.throwIfAborted();
  watch.start(async call => {
    if (context.abortSignal.aborted) return;
    if (call.kind === 'value') update(call.value);
    else failed();
  });
  watch.closed.then(() => { if (!context.abortSignal.aborted) failed(); });
  update(watch.value);
}

export async function openChat(client, sessionsSDK, app, publish, session, Chat, { person, extras, frame }) {
  if (typeof app !== 'string') throw Error('Missing chat scope');
  const { context } = session;
  const last = extras.last(client, app);
  let thread, pending, error;
  let rows = [], projects = [];

  async function hold(type, params, ctx) {
    const ref = await client.get(type, params, ctx, { follow: [] });
    void untilAborted(ctx).then(() => ref.release());
    ctx.abortSignal.throwIfAborted();
    return ref;
  }

  function active(id) {
    return rows.some(row => row.id === id && !row.archived);
  }

  function emit() {
    const stream = thread?.stream;
    if (!context.abortSignal.aborted) publish({
      rows, projects, selected: thread?.id ?? null, stream: stream?.id, conversation: stream?.conversation, error,
    });
  }

  function clear(reason) {
    thread?.cancel();
    thread = undefined;
    error = reason;
    emit();
  }

  async function connect(current, conversation) {
    if (current.stream?.conversation === conversation) return;
    current.stream?.cancel();
    const stream = { conversation, ...withCancel(current.context) };
    current.stream = stream;
    const { abortSignal } = stream.context;
    const stopped = () => { if (!abortSignal.aborted) clear(unavailable); };
    emit();
    const timeout = setTimeout(stopped, 15000);
    try {
      const params = { session: current.id, conversation };
      const page = await chatHost(client, sessionsSDK, extras, person, params, stream.context, stopped);
      if (abortSignal.aborted) return;
      stream.id = uuidv7();
      stream.page = page;
      emit(); // The page needs the stream id before onMessage drains buffered frames.
      let queued = 0;
      page.onClose(stopped);
      page.onMessage(bytes => {
        if (abortSignal.aborted) return;
        queued += bytes.length;
        if (bytes.length > maxFrame || queued > 8 * maxFrame) return stopped();
        void frame(stream.id, bytes).then(() => { queued -= bytes.length; }, stopped);
      });
    } catch { stopped(); }
    finally { clearTimeout(timeout); }
  }

  function select(id) {
    pending = undefined;
    if (thread?.id === id) return;
    thread?.cancel();
    error = undefined;
    last.set(id);
    const current = { id, ...withCancel(context) };
    thread = current;
    emit();
    const failed = () => { if (!current.context.abortSignal.aborted) clear(unavailable); };
    const activity = ({ summary }) => void connect(current, summary?.main ?? sessionsSDK.ROOT_MAIN);
    void hold(Workspace, { workspace: id }, current.context)
      .then(workspace => follow(workspace.activity, current.context, activity, failed)).catch(failed);
  }

  function history(sessions) {
    rows = sessions.filter(row => app === '' || row.origin === app)
      .map(({ id, title, archived, origin }) => ({ id, title, archived, origin }));
    if (pending && pending !== creating && active(pending)) select(pending);
    else if (thread && !active(thread.id)) clear(unavailable);
    else emit();
  }

  async function receive(action) {
    if (context.abortSignal.aborted || !action) return;
    if (action.op === 'frame' || action.op === 'failed') {
      const stream = thread?.stream;
      if (!stream?.page || action.stream !== stream.id) return;
      if (action.op === 'failed') return clear(unavailable);
      try {
        const bytes = Uint8Array.fromBase64(action.data);
        if (bytes.length > maxFrame) return clear(unavailable);
        stream.page.send(bytes);
      } catch { clear(unavailable); }
      return;
    }
    if (pending === creating) return;
    if (action.op === 'select' && active(action.id)) return select(action.id);
    if (action.op !== 'create') return;
    pending = creating;
    error = undefined;
    emit();
    try {
      const { id } = await registry.create(action.project ? { project: action.project } : {}, context);
      if (context.abortSignal.aborted) return;
      pending = id;
      if (active(id)) select(id);
      else clear();
    } catch {
      pending = undefined;
      error = 'Could not create chat';
      emit();
    }
  }

  const registry = await hold(Chat, { app }, context);
  await follow(registry.sessions, context, history, () => {
    rows = [];
    clear(unavailable);
    session.cancel();
  });
  context.abortSignal.throwIfAborted();
  if (registry.projects) {
    const show = value => { projects = value; emit(); };
    void follow(registry.projects, context, show, () => show([])).catch(() => show([]));
  }
  const id = last.read();
  const resume = active(id) ? id : rows.find(row => !row.archived)?.id;
  if (resume) select(resume);
  else await receive({ op: 'create' });
  return receive;
}
