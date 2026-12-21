/**
 * An empty `find` matches at position 0 of every file, so applying it would
 * insert the replacement at the top. The server drops such a proposal.
 */
import { check, eq } from './assert.mjs';
import { diagnose } from '../src/ai.ts';

for (const k of ['OPENROUTER_API_KEY', 'ANTHROPIC_API_KEY', 'ALDINE_AI_BASE_URL', 'ALDINE_AI_MODEL']) delete process.env[k];
process.env.OPENAI_API_KEY = 'test-ai-key';

let fixes = [];
globalThis.fetch = async () => new Response(JSON.stringify({
  choices: [{ message: { content: JSON.stringify({ explanation: 'x', fixes }) } }],
}), { status: 200, headers: { 'content-type': 'application/json' } });
const ask = async () => (await diagnose({ rootFile: 'main.tex', files: [], errors: [], log: '' })).fixes;

const good = { file: 'main.tex', find: '\\bad', replace: '' };
fixes = [{ file: 'main.tex', find: '', replace: '\\usepackage{amsmath}' }, good];
const kept = await ask();
check(kept.length === 1, 'the proposal with an empty find is dropped');
eq(kept[0], good, 'the other proposal stays, its empty replacement included');

fixes = [{ file: 'main.tex', find: '', replace: 'x' }];
eq(await ask(), [], 'nothing usable leaves an empty list');

console.log('ai-empty-find: ok');
