/**
 * What a killed compiler left of its runs (apps/compiler/sandbox.js, sweepRuns)
 * goes at the next start; what belongs to a program that still runs stays.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { eq } from './assert.mjs';

const { sweepRuns } = createRequire(import.meta.url)('../../compiler/sandbox.js');
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-run-folders-')));
try {
  const gone = spawnSync(process.execPath, ['-e', '']).pid;
  for (const name of [`aldine-run-${gone}-a`, `aldine-run-${process.pid}-b`, `aldine-run-${process.ppid}-c`, 'aldine-run-d', 'other']) {
    fs.mkdirSync(path.join(tmp, name, 'home'), { recursive: true });
    fs.writeFileSync(path.join(tmp, name, 'home/f'), 'x');
  }
  sweepRuns(tmp);
  eq(fs.readdirSync(tmp).sort(), [`aldine-run-${process.ppid}-c`, 'aldine-run-d', 'other'].sort(), 'only those of programs that are gone, and of this one before it began');
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }
console.log('compiler-run-folders: ok');
