/**
 * The policy the PDF viewer carries itself. An assistant's app shows it in a
 * sandbox of its own and adds a policy from the resource's metadata; this one
 * holds wherever the page is opened. It loads nothing from anywhere and may
 * ask one address, this instance, for the PDF.
 *
 * Its one script stands inline, and is not named by a hash: whether an app
 * adds a script to the page it embeds is not ours to know, and with a hash
 * that would stop the viewer. No imports: the end-to-end test uses it as it is.
 */
export function viewerPolicy(origin: string): string {
  return [
    "default-src 'none'",
    "script-src 'unsafe-inline' 'wasm-unsafe-eval'",
    "style-src 'unsafe-inline'",
    'img-src data: blob:',
    'font-src data: blob:',
    `connect-src ${origin}`,
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ');
}

/** The viewer page with its policy as the first thing it reads after the charset. */
export function withViewerPolicy(html: string, origin: string): string {
  return html.replace('<meta charset="utf-8">', (m) => `${m}\n<meta http-equiv="Content-Security-Policy" content="${viewerPolicy(origin)}">`);
}
