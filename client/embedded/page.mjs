import { widgetID } from '../runtime/widget-id.mjs';

export function embeddedHtml(publicPageHtml, app) {
  if (app !== undefined && !/^[a-zA-Z0-9._-]+$/.test(app)) throw Error('Invalid app id');
  const thing = widgetID(app);
  const head = publicPageHtml.match(/<script nonce="[^"]+">([\s\S]*?\nrun\(\[.*?\]\);)\nif \(localStorage/);
  const bootstrap = publicPageHtml.match(/<script nonce="[^"]+">globalThis\.chordPage=.*?<\/script>/);
  const styles = publicPageHtml.match(/<link rel="stylesheet" href="\/[^"<>]+">/g);
  const plugins = publicPageHtml.match(/<script defer src="\/_chord\/web\/[^"<>]+"><\/script>/);
  if (!head || !bootstrap || !styles || !plugins) throw Error('Unsupported Pi Roam page assets');
  return `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>Pi Roam</title>
<script>${head[1]}</script>
${bootstrap[0]}
${styles.join('\n')}
${plugins[0]}
<script type="module" src="/embedded/page.js"></script>
</head><body><div id="root"${app === undefined ? '' : ` data-app="${app}"`}${thing ? ` data-widget="${thing}"` : ''}></div></body></html>`;
}
