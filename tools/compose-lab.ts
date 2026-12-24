import { dirname, join, resolve } from 'node:path';
import { run } from '../integration/verify.ts';

const parent = resolve(process.argv[2]);
const source = process.argv[3] ? resolve(process.argv[3]) : join(parent, 'Contents/Resources/apps.json');
await run(join(parent, 'Contents/MacOS/Pip'), ['--compose', source]);
const check = join(import.meta.dirname, '../integration/check.ts');
console.log((await run(process.execPath, [check, dirname(parent), '--expected', source])).stdout.trim());
