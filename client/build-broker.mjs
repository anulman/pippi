import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = process.env.PI_ROAM_ROOT;
const manifest = resolve(root, 'package.json');
const { name, version } = JSON.parse(await readFile(manifest, 'utf8'));
if (name !== '@earendil-works/pi-roam' || version !== '1.10.0') throw Error('Expected Pi Roam 1.10.0');
const esbuild = createRequire(manifest)('esbuild');
await esbuild.build({
  entryPoints: [fileURLToPath(new URL('./assets-service.mjs', import.meta.url))],
  outfile: resolve(process.argv[2], 'assets-service.mjs'),
  bundle: true, platform: 'node', format: 'esm', target: 'node26',
});
const own = await readFile(resolve(root, 'dist/plugins/providers/own.js'), 'utf8');
const models = own.match(/export const ModelProviderModels = providersPlugin\.remote\("model-provider-models", \{[\s\S]*?\n\}\);/);
if (!models) throw Error('Missing Pi model picker contract');

// Chord recognizes only contracts declared by its own module instance. Use the signed-in page's SDK.
const sdk = '@earendil-works/pi-roam/v1';
const modules = new Map([
  [sdk, 'module.exports = pippiSDK'],
  [`${sdk}/html-widgets`, 'module.exports = pippiWidgets'],
  ['pi:model-picker', `const { plugin, listOf, obj, Server, str } = pippiSDK;
    const { ProviderId, ModelInfo, ModelsRefreshedAt } = pippiProviders;
    const providersPlugin = plugin('pi.providers');
    ${models[0]}`],
]);
await esbuild.build({
  entryPoints: [fileURLToPath(new URL('./runtime/browser.mjs', import.meta.url))],
  outfile: resolve(process.argv[2], 'broker.js'),
  bundle: true, platform: 'browser', format: 'iife', globalName: 'runtime', target: 'esnext', minify: true,
  plugins: [{
    name: 'page-sdk',
    setup(build) {
      build.onResolve({ filter: /^(?:@earendil-works\/|pi:)/ }, ({ path }) => ({ path, namespace: 'page-sdk' }));
      build.onLoad({ filter: /.*/, namespace: 'page-sdk' }, ({ path }) => ({ contents: modules.get(path) }));
    },
  }],
  banner: { js: `(() => {
    function make(pippiSDK, pippiWidgets, pippiProviders) {` },
  footer: { js: `
      return runtime;
    }
    const hostProtocol = 1;
    let broker, sdk, widgets;
    window.pippiBroker = Object.freeze({
      hostProtocol,
      artwork(image) { return broker?.artwork(image); },
      bind(client, person, nextSDK, nextWidgets, sessions, Chat, policies, chatSDK, pluginProtocol) {
        if (pluginProtocol !== hostProtocol || !client || !person || !nextSDK || !nextWidgets ||
            !sessions || !Chat || !chatSDK?.providers || !(policies instanceof Map)) {
          broker?.bind(null);
          broker = sdk = widgets = undefined;
          if (client && pluginProtocol !== hostProtocol) {
            void window.webkit?.messageHandlers?.pippiDevice?.postMessage({ version: 1, op: 'incompatible' }).catch(() => {});
          }
          return;
        }
        if (!broker || sdk !== nextSDK || widgets !== nextWidgets) {
          broker?.bind(null);
          sdk = nextSDK;
          widgets = nextWidgets;
          broker = make(sdk, widgets, chatSDK.providers);
        }
        return broker.bind(client, person, sessions, Chat, policies, chatSDK);
      },
      get ready() { return !!broker; },
      async open(key, app) {
        if (!broker) throw Error('Host unavailable');
        await broker.open(key, app);
      },
      chat(key, action) { return broker?.chat(key, action); },
      receive(key, data) { broker?.receive(key, data); },
      close(key) { broker?.close(key); },
    });
  })();` },
});
