import fs from 'node:fs';
import path from 'node:path';
import { writeProjectFile } from './projectwrite.js';

/** The compiler writes the same bytes (keepOutOfGit in apps/compiler/server.js). */
const IGNORE_ALL = '*\n';

/**
 * Keep an output directory out of git with a .gitignore of its own. Git takes
 * the one nearest to a file, so no rule of the project's can bring the output
 * back in. Not through a link: `.aldine-out` may be one to a source folder,
 * whose files it would hide. Never throws: a commit must not fail on this.
 */
export function keepOutOfGit(outDir: string): void {
  try {
    if (!fs.lstatSync(outDir).isDirectory()) return;
    const file = path.join(outDir, '.gitignore');
    const st = fs.lstatSync(file, { throwIfNoEntry: false });
    if (st?.isFile() && fs.readFileSync(file, 'utf8') === IGNORE_ALL) return;
    if (st?.isDirectory()) fs.rmSync(file, { recursive: true, force: true });
    writeProjectFile(file, IGNORE_ALL);
  } catch { /* a folder that went away meanwhile, or takes no new files */ }
}
