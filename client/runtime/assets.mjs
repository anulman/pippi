import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { widgetID } from './widget-id.mjs';
import { embeddedHtml } from '../embedded/page.mjs';

function pagePolicy(policy) {
  const images = ["'self'", 'data:', 'blob:'];
  if (policy && !policy.includes(',')) {
    const rule = policy.split(';').map(rule => rule.trim().split(/\s+/)).find(([name]) => name === 'img-src');
    for (const source of rule ?? []) {
      if (/^https:\/\/[a-z0-9.-]+(?::\d+)?(?:\/[^\s;]*)?$/i.test(source)) images.push(source);
    }
  }
  return `default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src ${images.join(' ')}; connect-src 'none'; frame-src 'self'; frame-ancestors 'none'`;
}

export async function pageAssets(origin, directory, apps) {
  const base = new URL(origin);
  if (base.origin !== origin || !(base.protocol === 'https:' || base.protocol === 'http:' && base.hostname === '127.0.0.1')) {
    throw Error('Invalid Pi origin');
  }
  async function asset(path) {
    const url = new URL(path, base);
    if (url.origin !== base.origin || url.pathname !== path) throw Error('Unexpected asset path');
    const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw Error(`Missing asset: ${path}`);
    return response;
  }
  async function bootstrap() {
    const response = await asset('/');
    return { html: await response.text(), policy: pagePolicy(response.headers.get('content-security-policy')) };
  }
  let first = await bootstrap();
  const pages = new Set(apps);
  for (const app of pages) embeddedHtml(first.html, app);
  const scripts = new Map();
  async function download(path) {
    const upstream = await asset(path);
    const type = upstream.headers.get('content-type') || 'application/octet-stream';
    return { type, body: Buffer.from(await upstream.arrayBuffer()) };
  }
  function publicAsset(path) {
    const script = /^\/_chord\/web\/(plugins|plugin\/[^/]+)\.[a-f0-9]+\.js$/.exec(path)?.[1];
    if (!script) return download(path);
    const cached = scripts.get(script);
    if (cached?.path === path) return cached.pending;
    const pending = download(path).catch(error => {
      if (scripts.get(script)?.pending === pending) scripts.delete(script);
      throw error;
    });
    scripts.set(script, { path, pending });
    return pending;
  }
  const frames = new Map();
  const server = createServer(async (request, response) => {
    try {
      const url = new URL(request.url, local);
      if (request.method !== 'GET' || request.headers.host !== url.host || url.origin !== local) throw Error();
      response.setHeader('X-Content-Type-Options', 'nosniff');
      response.setHeader('Cache-Control', 'no-store');
      const path = url.pathname;
      if (path === '/') {
        const app = url.searchParams.get('app');
        if (!pages.has(app)) throw Error();
        const { html, policy } = first ?? await bootstrap();
        first = undefined;
        response.setHeader('Content-Security-Policy', policy);
        response.setHeader('Referrer-Policy', 'no-referrer');
        response.setHeader('Content-Type', 'text/html; charset=utf-8');
        response.end(embeddedHtml(html, app));
      } else if (frames.has(request.url)) {
        const signed = frames.get(request.url);
        frames.delete(request.url);
        const frame = await fetch(signed, { redirect: 'error', signal: AbortSignal.timeout(15000) });
        const policy = frame.headers.get('content-security-policy');
        if (!frame.ok || !policy?.split(';').some(rule => rule.trim() === 'sandbox allow-scripts allow-modals')) throw Error();
        response.setHeader('Content-Security-Policy', policy);
        response.setHeader('X-Frame-Options', 'SAMEORIGIN');
        response.setHeader('Referrer-Policy', 'no-referrer');
        response.setHeader('Content-Type', 'text/html; charset=utf-8');
        response.end(Buffer.from(await frame.arrayBuffer()));
      } else if (/^\/embedded\/[A-Za-z0-9_.-]+\.js$/.test(path)) {
        response.setHeader('Content-Type', 'text/javascript');
        response.end(await readFile(resolve(directory, path.slice(1))));
      } else if (path === '/tokens.css' || path.startsWith('/fonts/elanor/') || path.startsWith('/_chord/web/')) {
        const { type, body } = await publicAsset(path);
        response.setHeader('Content-Type', type);
        response.end(body);
      } else throw Error();
    } catch {
      response.writeHead(404).end();
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const local = `http://127.0.0.1:${server.address().port}`;
  return {
    register(app) {
      if (!/^[a-zA-Z0-9._-]+$/.test(app)) throw Error('Invalid app id');
      pages.add(app);
    },
    registerWidgetFrame(app, relative) {
      const match = /^\/x\/pi\.html-widgets\/frame\/[a-zA-Z0-9_-]*\/([0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})\/[1-9]\d*\?pi-roam-token=[a-zA-Z0-9_-]+$/.exec(relative);
      if (!pages.has(app) || !match || widgetID(app) !== match[1]) throw Error('Invalid widget frame');
      const path = `/widget-frame/${match[1]}/${randomUUID()}`;
      frames.set(path, new URL(relative, base));
      setTimeout(() => frames.delete(path), 60000).unref();
      return path;
    },
    url(app) {
      if (!pages.has(app)) throw Error('Unregistered app');
      return `${local}/?app=${encodeURIComponent(app)}`;
    },
    close() { frames.clear(); server.close(); server.closeAllConnections(); },
  };
}
