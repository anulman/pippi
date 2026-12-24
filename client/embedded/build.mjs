import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';

// Use the installed entry's providers, reporting and render callback. Never import its browser boot path.
function embeddedEntry(source, chat) {
  function section(start, end) {
    const from = source.indexOf(start);
    const to = end ? source.indexOf(end, from) : source.length;
    if (from < 0 || to <= from) throw Error(`Unsupported Pi Roam page near ${start}`);
    return source.slice(from, to);
  }
  return `
    import { ThingPages } from '@earendil-works/pi-roam/v1/web/kit';
    import { WidgetKind, WidgetView } from '@earendil-works/pi-roam/v1/html-widgets';
    import { Apps, useHostedRoute, useTargetNames } from '@earendil-works/pi-roam/v1/web';
    import { jsx as _jsx } from 'react/jsx-runtime';
    import { useState } from 'react';
    ${section('import { reloadState', 'import { forgetSignIn')}
    ${section('import { thingsPageFacet', 'import { SignedOut')}
    ${section('import { TooOld', 'function refused')}
    const { app, widget: thing } = document.getElementById('root').dataset;
    function Surface({ view, ...props }) {
      const [piece, setPiece] = useState([]);
      const route = useHostedRoute(view?.route, piece, setPiece);
      return view ? <view.component {...props} route={route} /> : <p role="alert">App unavailable</p>;
    }
    function EmbeddedApp() {
      const view = useRegistry(Apps)?.byId.get(app)?.value;
      return <Surface view={view} root={null} path={[]} focus={null} />;
    }
    function EmbeddedWidget() {
      const { things, loading } = useTargetNames({ things: [thing] });
      const target = things.get(thing);
      const page = useRegistry(ThingPages)?.get(WidgetKind.name)?.value;
      const view = page?.views.find(entry => entry.id === WidgetView);
      if (loading) return null;
      if (!view || target?.kind !== WidgetKind.name) return <p role="alert">Widget unavailable</p>;
      return <div data-pippi-widget={thing} style={{ display: 'flex', flex: 1, height: '100%', minHeight: 0 }}>
        <Surface view={view} workspace={target.workspace} thing={thing} />
      </div>;
    }
    ${chat}
    const Root = window.pippiChat ? EmbeddedChat : thing ? EmbeddedWidget : EmbeddedApp;
    if (typeof window.pippiRuntime?.connect !== 'function') {
      show(_jsx('p', {role: 'alert', children: 'Host unavailable'}));
    } else if (!('navigation' in window)) {
      show(_jsx(TooOld, {}));
    } else {
      startPageHistory();
      ${section('const reports = pagePluginReports()', 'connect: () => new WebSocket')}
        connect: () => window.pippiRuntime.connect(),
        canRetry: async () => false,
      ${section('modules: WEB_MODULES')}
  `;
}

export async function buildEmbedded(roamRoot, outdir) {
  const manifest = resolve(roamRoot, 'package.json');
  const { name, version } = JSON.parse(await readFile(manifest, 'utf8'));
  if (name !== '@earendil-works/pi-roam' || version !== '1.10.0') throw Error('Expected Pi Roam 1.10.0');
  const web = resolve(roamRoot, 'dist/src/web');
  const source = await readFile(join(web, 'page.js'), 'utf8');
  const chat = await readFile(new URL('./chat.jsx', import.meta.url), 'utf8');
  const esbuild = createRequire(manifest)('esbuild');
  await esbuild.build({
    absWorkingDir: web,
    stdin: { contents: embeddedEntry(source, chat), resolveDir: web, sourcefile: 'embedded.jsx', loader: 'jsx' },
    jsx: 'automatic',
    outdir: resolve(outdir, 'embedded'), entryNames: 'page', bundle: true,
    format: 'esm', splitting: true, minify: true, target: 'esnext',
  });
}

if (import.meta.main) await buildEmbedded(process.env.PI_ROAM_ROOT, process.argv[2]);
