import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildEmbedded } from '../../../client/embedded/build.mjs';
import manifest from '../../../plugins/pippi/plugin.json' with { type: 'json' };
import { embeddedHtml } from '../../../client/embedded/page.mjs';

const root = process.env.PI_ROAM_ROOT;
const { BACKGROUND_CONTEXT } = await import(join(root, 'dist/src/api/v1/index.js'));
const { testServer } = await import(join(root, 'dist/src/api/v1/testing.js'));
const output = await mkdtemp(join(tmpdir(), 'page-'));
try {
  await buildEmbedded(root, output);
  const module = await readFile(join(output, 'embedded/page.js'), 'utf8');
  assert.match(module, /window\.pippiRuntime\.connect\(\)/);
  assert.doesNotMatch(module, /new WebSocket\(/);
  const server = await testServer({}, BACKGROUND_CONTEXT);
  try {
    const origin = `http://127.0.0.1:${server.port}`;
    const response = await fetch(origin, {redirect: 'error'});
    assert.equal(response.status, 200);
    const original = await response.text();
    const html = embeddedHtml(original, 'meal.plan.app');
    assert.doesNotMatch(html, /pi\.sign-in|pi-roam\.page-sign-in|modulepreload/);
    assert.match(html, /data-app="meal.plan.app"/);
    assert.doesNotMatch(embeddedHtml(original), /data-app=/);
    assert.throws(() => embeddedHtml(original, '"><script>'));
    assert.throws(() => embeddedHtml(''));
    const id = crypto.randomUUID();
    const widget = `${manifest.name}.widget-${id}`;
    assert.ok(embeddedHtml(original, widget).includes(`data-widget="${id}"`));
    for (const other of [`third.party.widget-${id}`, `${widget}-extra`, `${manifest.name}.widget-bad`]) {
      assert.doesNotMatch(embeddedHtml(original, other), /data-widget=/);
    }
    const plugin = html.match(/<script defer src="([^"]+)"/)[1];
    assert(html.indexOf('globalThis.chordPage') < html.indexOf(plugin));
    assert(html.indexOf(plugin) < html.indexOf('/embedded/page.js'));
    const script = await fetch(origin + plugin, {redirect: 'error'});
    assert.equal(script.status, 200);
    assert.match(await script.text(), /chordFacet/);
    console.log('Built embedded client and assembled public SDK page with Chord web plugins');
  } finally {
    await server.close(BACKGROUND_CONTEXT);
  }
} finally {
  await rm(output, {recursive: true, force: true});
}
