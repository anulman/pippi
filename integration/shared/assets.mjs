import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { BACKGROUND_CONTEXT as ctx } from '@earendil-works/pi-roam/v1';
import { testServer } from '@earendil-works/pi-roam/v1/testing';
import { pageAssets } from '../../client/runtime/assets.mjs';
import { engineering } from '../../examples/engineering/plugin.ts';
import { MealApp } from '../../examples/meal-plan/plugin.ts';

const apps = [MealApp, engineering.app('app')];
const server = await testServer({ recording: 'recorded', plugins: [resolve('examples/meal-plan'), resolve('examples/engineering')] }, ctx);
const transfers = [];
let bundle;
let failNext = false;
const upstream = createServer(async (request, response) => {
  const path = request.url;
  if (failNext && path === bundle.path) {
    failNext = false;
    return response.writeHead(503).end();
  }
  const source = await fetch(`http://127.0.0.1:${server.port}${path}`);
  const type = source.headers.get('content-type');
  const body = Buffer.from(await source.arrayBuffer());
  if (path.endsWith('.js')) bundle ??= { path, type, body };
  transfers.push({ path, bytes: body.length });
  response.writeHead(source.status, { 'Content-Type': type }).end(body);
});

let assets;
async function script(app) {
  const page = await fetch(assets.url(app));
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.ok(html.includes(`data-app="${app}"`));
  return new URL(html.match(/<script defer src="([^"]+\.js)"/)[1], page.url);
}
async function load(url) {
  const response = await fetch(url);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), bundle.type);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.ok(Buffer.from(await response.arrayBuffer()).equals(bundle.body));
}

try {
  upstream.listen(0, '127.0.0.1');
  await once(upstream, 'listening');
  const origin = `http://127.0.0.1:${upstream.address().port}`;
  assets = await pageAssets(origin, process.cwd(), apps);
  const urls = await Promise.all(apps.map(script));
  await Promise.all(urls.map(load));
  await load(await script(MealApp));
  const downloads = transfers.filter(t => t.path === bundle.path);
  const bytes = downloads.reduce((sum, t) => sum + t.bytes, 0);
  console.log(`Two apps and relaunch: upstream plugin JS GETs=${downloads.length}, body bytes=${bytes}`);
  assert.match(bundle.type, /javascript/);
  assert.ok(bundle.body.length > 0);
  assert.equal(downloads.length, 1);
  assert.equal(bytes, bundle.body.length);

  const css = new URL('/tokens.css', urls[0]);
  for (let i = 0; i < 2; i++) {
    const response = await fetch(css);
    assert.equal(response.status, 200);
    await response.arrayBuffer();
  }
  assert.equal(transfers.filter(t => t.path === css.pathname).length, 2);
  assets.close();
  assets = await pageAssets(origin, process.cwd(), apps);
  failNext = true;
  const retry = await script(MealApp);
  assert.equal((await fetch(retry)).status, 404);
  await load(retry);
  await load(retry);
  assert.equal(transfers.filter(t => t.path === bundle.path).length, 2);
} finally {
  assets?.close();
  upstream.close();
  upstream.closeAllConnections();
  await server.close(ctx);
}
