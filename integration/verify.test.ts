import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { smoke } from './verify.ts';

test('a failed or hung smoke run leaves no sibling and ignores other processes', async () => {
  const root = await mkdtemp(join(tmpdir(), 'siblings-'));
  const other = spawn('sleep', ['10']);
  try {
    const hung = join(root, 'hung');
    const fail = join(root, 'fail');
    await writeFile(hung, '#!/bin/sh\necho $$ > "$0.pid"\nexec sleep 10\n');
    await writeFile(fail, '#!/bin/sh\nsleep .1\nexit 3\n');
    for (const file of [hung, fail]) await chmod(file, 0o700);
    for (const children of [[hung, fail], [hung]]) {
      await assert.rejects(smoke(children, 500));
      const pid = Number(await readFile(`${hung}.pid`, 'utf8'));
      assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' });
      await rm(`${hung}.pid`);
      assert.equal(other.exitCode, null);
    }
  } finally {
    other.kill();
    await rm(root, { recursive: true });
  }
});
