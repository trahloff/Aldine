import { EditorView } from '@codemirror/view';

/** What is typed scrolls clear of the notices (Toast.tsx), which lie over the bottom of the text until they are answered. */
export const noticeMargin = EditorView.scrollMargins.of((view) => {
  const el = document.querySelector('.toasts');
  if (!el?.childElementCount) return null;
  const t = el.getBoundingClientRect();
  const s = view.scrollDOM.getBoundingClientRect();
  if (t.right <= s.left || t.left >= s.right || t.top >= s.bottom || t.top < s.top + s.height / 3) return null;
  return { bottom: s.bottom - t.top + 8 };
});
