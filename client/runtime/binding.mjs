import { memberNames, ticksOf, Workspace } from '@earendil-works/pi-roam/v1';

export function contractBinding({ type, params, admission, read, allow = [], mapResult }) {
  const { state, methods, events } = memberNames(type);
  if (type.kind !== 'remote' || events.length || type === Workspace) throw Error('Unsupported plain contract');
  if (read.some(name => !state.includes(name)) || allow.some(name => !methods.includes(name))) {
    throw Error('Unknown contract member');
  }
  const ticks = ticksOf(type);
  const granted = new Set();
  const visible = new Set();
  function grant(tick) {
    if (granted.has(tick.name)) return;
    granted.add(tick.name);
    for (const name of tick.gives) {
      const child = ticks.find(other => other.name === name);
      if (child) grant(child);
      else visible.add(name);
    }
  }
  for (const name of [...read, ...allow]) {
    const sources = ticks.filter(tick => tick.gives.includes(name));
    if (sources.length > 1) throw Error('Ambiguous contract grant');
    if (sources.length) grant(sources[0]);
  }
  const gated = new Set(ticks.flatMap(tick => tick.gives));
  if (state.some(name => !read.includes(name) && (!gated.has(name) || visible.has(name)))) {
    throw Error('Contract would expose unrequested state');
  }
  return { type, params, admission, ticks: [...granted], allow, mapResult };
}
