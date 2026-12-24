import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { run } from './verify.ts';

const meal = { id: 'planner.weekly', name: 'Meal Planning', bundleSuffix: 'meal-planning', symbol: 'calendar', color: '28736B' };
for (const apps of [[], [meal]]) {
  const root = await mkdtemp(join(tmpdir(), 'pip-catalog-'));
  try {
    const parent = join(root, 'Operator.app');
    const spec = join(root, 'source.json');
    await writeFile(spec, JSON.stringify(apps));
    await run('ditto', [process.argv[2], parent]);
    await run(join(parent, 'Contents/MacOS/Pip'), ['--compose', spec]);
    await run('codesign', ['--verify', '--deep', '--strict', parent]);
    const check = () => run(process.execPath, [join(import.meta.dirname, 'check.ts'), root, '--expected', spec]);
    console.log((await check()).stdout.trim());
    if (apps.length) {
      await rm(join(root, 'Apps/Meal Planning.app'), { recursive: true });
      await assert.rejects(check(), { code: 1 });
    }
    const catalog = join(root, 'Apps/catalog.json');
    for (const bad of ['bad json', '[{}]', JSON.stringify([...apps, { id: 'broken' }])]) {
      await writeFile(catalog, bad);
      await assert.rejects(check(), { code: 1 });
    }
    await rm(catalog);
    await assert.rejects(check(), { code: 1 });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}
