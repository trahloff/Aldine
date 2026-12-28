import crypto from 'node:crypto';
import { config } from './config.js';

/**
 * The Content-Security-Policy of the app's pages: scripts only from this
 * server, plus the one inline script of index.html, named by its hash.
 * Whatever else finds its way into a page (a name, a comment, a formula, a
 * file's text) does not run, and a script that did could reach no other host.
 *
 * Styles may stand inline: the editor, KaTeX and pdf.js write them as they
 * go. `wasm-unsafe-eval` is pdf.js decoding JPEG 2000 images in its worker,
 * which takes its policy from the response of the worker's own file; it does
 * not allow eval().
 *
 * ALDINE_CSP: `on` (default), `report` (browsers name what they would have
 * blocked in their console and block nothing) or `off`. ALDINE_CSP_ALLOW:
 * origins a plugin of the instance needs.
 */
export type CspMode = 'on' | 'report' | 'off';

export function cspMode(env: NodeJS.ProcessEnv = process.env): CspMode {
  const v = (env.ALDINE_CSP || '').trim().toLowerCase();
  return v === 'report' ? 'report' : ['off', '0', 'false', 'no'].includes(v) ? 'off' : 'on';
}

/** ALDINE_CSP_ALLOW as origins; what is none is left out and named at start. */
export function cspAllow(env: NodeJS.ProcessEnv = process.env): { origins: string[]; bad: string[] } {
  const origins: string[] = [], bad: string[] = [];
  for (const raw of (env.ALDINE_CSP_ALLOW || '').split(',').map((s) => s.trim()).filter(Boolean)) {
    let u: URL | null = null;
    try { u = new URL(raw); } catch { /* not a URL */ }
    if (u && ['https:', 'http:', 'wss:', 'ws:'].includes(u.protocol) && u.host && !u.username && u.pathname === '/' && !u.search && !u.hash) origins.push(`${u.protocol}//${u.host}`);
    else bad.push(raw);
  }
  return { origins, bad };
}

export function cspWarnings(env: NodeJS.ProcessEnv = process.env): string[] {
  const out: string[] = [];
  const raw = (env.ALDINE_CSP || '').trim();
  if (raw && !['on', '1', 'true', 'yes', 'report', 'off', '0', 'false', 'no'].includes(raw.toLowerCase())) out.push(`[aldine] ALDINE_CSP=${JSON.stringify(raw.slice(0, 40))} is not "on", "report" or "off"; using "on"`);
  const { bad } = cspAllow(env);
  if (bad.length) out.push(`[aldine] ALDINE_CSP_ALLOW: ignored ${bad.map((b) => JSON.stringify(b.slice(0, 80))).join(', ')}; each entry is an origin like https://plugins.example.org`);
  return out;
}

/** Hashes of the scripts that stand in the page itself. JSON blocks do not run and need none. */
export function inlineScriptHashes(html: string): string[] {
  const out: string[] = [];
  for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    if (/\ssrc\s*=/i.test(m[1]) || /\stype\s*=\s*"application\/(?:ld\+)?json"/i.test(m[1])) continue;
    out.push(`'sha256-${crypto.createHash('sha256').update(m[2]).digest('base64')}'`);
  }
  return out;
}

export function appPolicy(html: string, env: NodeJS.ProcessEnv = process.env, publicUrl = config.publicUrl): string {
  const { origins } = cspAllow(env);
  // 'self' covers the collab socket in every current browser; an older Safari wants the address in full.
  let socket: string[] = [];
  try { if (publicUrl) { const u = new URL(publicUrl); socket = [`${u.protocol === 'https:' ? 'wss' : 'ws'}://${u.host}`]; } } catch { /* config.ts falls back too */ }
  const more = origins.length ? ` ${origins.join(' ')}` : '';
  return [
    "default-src 'self'",
    `script-src 'self' 'wasm-unsafe-eval'${inlineScriptHashes(html).map((h) => ` ${h}`).join('')}${more}`,
    `style-src 'self' 'unsafe-inline'${more}`,
    `img-src 'self' data: blob:${more}`,
    `font-src 'self' data:${more}`,
    `connect-src 'self'${socket.map((s) => ` ${s}`).join('')}${more}`,
    "worker-src 'self' blob:",
    "frame-src 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
}

/** For answers that are data: opened as a page they load and run nothing. */
export const DATA_POLICY = "default-src 'none'; frame-ancestors 'none'";

/**
 * The headers of a page of the app. Whether a page may stand in another one's
 * frame never depends on the setting: the consent page grants access on one click.
 */
export function pageHeaders(html: string, env: NodeJS.ProcessEnv = process.env): Record<string, string> {
  const mode = cspMode(env);
  if (mode === 'on') return { 'content-security-policy': appPolicy(html, env) };
  const frames = { 'content-security-policy': "frame-ancestors 'none'" };
  return mode === 'off' ? frames : { ...frames, 'content-security-policy-report-only': appPolicy(html, env) };
}
