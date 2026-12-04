import { test as base, expect } from '@playwright/test';

/**
 * The fonts Linux CI falls back to. E2E_LINUX_FONTS=1 forces them on every
 * page, so caret and click targets that depend on glyph metrics can be
 * checked on a Mac before CI does.
 */
export const LINUX_FONTS = `:root, :root[data-theme] {
  --font-serif: "DejaVu Serif", "Liberation Serif", serif !important;
  --font-ui: "DejaVu Sans", "Liberation Sans", sans-serif !important;
  --font-mono: "DejaVu Sans Mono", "Liberation Mono", monospace !important;
}`;

/** Shared test base for the suites, so a page-wide setup has one place to go. */
export const test = process.env.E2E_LINUX_FONTS
  ? base.extend({
    context: async ({ context }, use) => {
      await context.addInitScript((css) => {
        document.addEventListener('DOMContentLoaded', () => { const s = document.createElement('style'); s.textContent = css; document.head.append(s); });
      }, LINUX_FONTS);
      await use(context);
    },
  })
  : base;

export { expect };
