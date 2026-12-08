export interface LogRow { type: 'error' | 'warning' | 'typesetting'; file?: string; line: number | null; message: string; context?: string }
export interface RunReading { ok: boolean; errors: LogRow[]; log: string; pages?: number; needsFullRun?: boolean }
export const DRAFT_RERUN_HINT: RegExp;
export function clipLog(log: string): string;
export function parseLog(log: string): LogRow[];
export function parseBibLog(log: string): LogRow[];
export function documentBodyReached(log: string): boolean;
export function boundLog(log: string): string;
export function projectRelative(errors: LogRow[], rootDir: string): LogRow[];
export function pagesWritten(log: string): number | null;
export function readRun(run: { log: string; blg?: string; rootFile: string; exitCode: number; pdf: boolean; draft: boolean }): RunReading;
