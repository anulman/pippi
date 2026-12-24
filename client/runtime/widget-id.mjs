import manifest from '../../plugins/pippi/plugin.json' with { type: 'json' };

const prefix = `${manifest.name}.widget-`;

export function widgetID(app) {
  if (!app?.startsWith(prefix)) return;
  const id = app.slice(prefix.length);
  if (/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id)) return id;
}
