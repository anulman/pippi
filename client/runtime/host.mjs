import {
  allow, constant, createHost, defineFacet, deny, forbidden, memberNames, ticksOf, uuidv7,
  BACKGROUND_CONTEXT, Server, Workspace, withAbortSignal,
} from '@earendil-works/pi-roam/v1';

function sameParams(requested, approved) {
  const keys = Object.keys(approved);
  return keys.length === Object.keys(requested).length &&
    keys.every(key => Object.hasOwn(requested, key) && Object.is(requested[key], approved[key]));
}

export function mirror(self, source) {
  return self.follow(async (observer, ctx) => {
    const watch = await source().watch(ctx);
    watch.start(async (call, context) => observer.advance(call, context));
    watch.closed.then(end => observer.end(end));
    return { value: watch.value, detach: () => void watch.stop() };
  });
}

function serve(host, { type, params, admission, ticks = [], allow: operations = [], mapResult, permits, ref }) {
  const { state, methods, events } = memberNames(type);
  const gated = new Set(ticksOf(type).flatMap(tick => tick.gives));
  if (events.length || ticks.some(tick => !ref.granted.has(tick))) throw new Error(`Unsupported grant for ${type.name}`);
  const permitted = new Set(operations);
  if (type === Workspace && (ticks.length || permitted.size)) throw Error('Workspace is identity-only');

  function implement(self) {
    const result = Object.create(null);
    for (const name of state) {
      const build = () => {
        if (type !== Workspace) return mirror(self, () => ref[name]);
        if (name === 'children') return constant([]);
        if (name !== 'info') throw Error('Unsupported workspace member');
        return constant({ present: false, workspace: ref.info.value.workspace,
          name: '', kind: '', parent: null, opensWith: null });
      };
      result[name] = gated.has(name) ? build : build();
    }
    for (const name of methods) {
      result[name] = (...args) => {
        if (!permitted.has(name) || (permits && !permits(name, args[0])) || ref.state.value.kind !== 'live') throw forbidden('Reader operation denied');
        const { abortSignal } = args.pop();
        args.push(abortSignal ? withAbortSignal(abortSignal, BACKGROUND_CONTEXT) : BACKGROUND_CONTEXT);
        const result = ref[name](...args);
        return mapResult ? result.then(value => mapResult(name, value)) : result;
      };
    }
    return result;
  }

  if (admission === undefined) {
    host.serve(type, (requested, _principal, self) => {
      if (!sameParams(requested, params)) throw forbidden('Reader binding denied');
      return implement(self);
    });
  } else {
    const decision = constant(allow({ ...admission, granted: ticks }));
    host.serve(type, (_params, _principal, _admitted, self) => implement(self), {
      admit: requested => sameParams(requested, params) ? decision : constant(deny('Reader binding denied')),
    });
  }
}

export function projection(client, context, name, invalidate, lifetime = BACKGROUND_CONTEXT) {
  let refs = [];
  async function bind(type, params, options = {}) {
    const ref = await client.get(type, params, context, { follow: type === Workspace ? [] : 'all' });
    if (!refs) {
      ref.release();
      throw Error('Upstream reference unavailable');
    }
    refs.push(ref);
    context.abortSignal?.throwIfAborted();
    const state = await ref.state.watch(lifetime);
    if (state.value.kind !== 'live') throw new Error('Upstream reference unavailable');
    state.start(invalidate);
    state.closed.then(invalidate, invalidate);
    const ticks = options.ticks ?? options.optionalTicks?.filter(tick => ref.granted.has(tick));
    return { ...options, type, params, ref, ticks };
  }
  async function load(host, bindings, extend) {
    const resolved = await Promise.all(bindings);
    const facet = defineFacet(serving => {
      for (const binding of resolved) serve(serving, binding);
      extend?.(serving);
    });
    const { failed } = await host.load([{ name, facet }], context);
    if (failed.length) throw new AggregateError(failed, `Failed to load ${name}`);
  }
  function release() {
    refs?.forEach(ref => ref.release());
    refs = null;
  }
  return { bind, load, release };
}

export async function createReaderHost({ client, bindings, onError }, ctx) {
  const local = createHost({ address: Server(), principal: { kind: 'reader-host' }, onError });
  const { bind, load, release } = projection(client, ctx, 'pip.reader', () => { void close().catch(onError); });
  let closing;
  function close(context = BACKGROUND_CONTEXT) {
    closing ??= local.close(context).finally(release);
    return closing;
  }
  try {
    await load(local, bindings.map(binding => bind(binding.type, binding.params, binding)));
    if (closing) throw new Error('Upstream reference unavailable');
    return {
      accept(link) {
        if (closing) throw new Error('Reader host closed');
        local.accept(link, { principal: { kind: 'reader', id: uuidv7() } }, BACKGROUND_CONTEXT);
      },
      close,
    };
  } catch (error) {
    await close();
    throw error;
  }
}
