/**
 * The policy the PDF viewer carries itself. An assistant's app shows it in a
 * sandbox of its own and adds a policy from the resource's metadata; this one
 * holds wherever the page is opened. It loads nothing from anywhere and may
 * ask one address, this instance, for the PDF. ALDINE_CSP is about the app's
 * pages and does not change it.
 *
 * Its one script stands inline, and is not named by a hash: whether an app
 * adds a script to the page it embeds is not ours to know, and with a hash
 * that would stop the viewer. No imports: the end-to-end test uses it as it is.
 */
export function viewerPolicy(origin: string | null): string {
  return [
    "default-src 'none'",
    "script-src 'unsafe-inline' 'wasm-unsafe-eval'",
    "style-src 'unsafe-inline'",
    'img-src data: blob:',
    'font-src data: blob:',
    `connect-src ${origin ?? "'none'"}`,
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ');
}

/**
 * The viewer page with its policy as the first thing in its head. A page
 * without a head tag, or with code before it, gets it before everything
 * else: the browser then opens the head for it. It is never left out.
 */
export function withViewerPolicy(html: string, origin: string | null): string {
  const meta = `<meta http-equiv="Content-Security-Policy" content="${viewerPolicy(origin)}">`;
  // a tag in a comment is none, and a policy put there would be none either
  const tags = html.replace(/<!--[\s\S]*?-->/g, (c) => ' '.repeat(c.length));
  const head = /<head(?:\s[^>]*)?>/i.exec(tags);
  const code = tags.search(/<(?:script|style|link|img|body)\b/i);
  const at = head && (code < 0 || head.index < code) ? head.index + head[0].length : /^\s*<!doctype[^>]*>/i.exec(tags)?.[0].length ?? 0;
  return `${html.slice(0, at)}\n${meta}${html.slice(at)}`;
}
