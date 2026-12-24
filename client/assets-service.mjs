import { createInterface } from 'node:readline';
import { pageAssets } from './runtime/assets.mjs';

const [origin] = process.argv.slice(2);
const requests = createInterface({ input: process.stdin });
let assets;
function stop() {
  assets?.close();
  process.exit();
}
requests.on('close', stop);
process.on('SIGTERM', stop);
process.stdout.on('error', stop);

for await (const line of requests) {
  const { app, frame } = JSON.parse(line);
  if (frame === undefined) {
    if (!assets) assets = await pageAssets(origin, import.meta.dirname, [app]);
    else assets.register(app);
    process.stdout.write(`${assets.url(app)}\n`);
  } else {
    try {
      process.stdout.write(`${assets.registerWidgetFrame(app, frame)}\n`);
    } catch {
      process.stdout.write('\n');
    }
  }
}
