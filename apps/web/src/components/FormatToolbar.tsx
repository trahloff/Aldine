import type { CodePaneHandle } from './CodePane';
import type { FormatState } from '../editor/visual/commands';
import { tip } from './Tooltip';
import { MenuButton, type MenuEntry } from './Menu';
import { IconBold, IconChevronDown, IconItalic, IconListBullet } from './Icons';

interface Props {
  target: React.RefObject<CodePaneHandle | null>;
  /** What is on at the caret; null before the editor has reported. */
  state?: FormatState | null;
  /** The sidebar's Outline is on screen, so Contents would repeat it. */
  outlineShown?: boolean;
}

const LEVELS = ['Section', 'Subsection', 'Subsubsection', 'Paragraph'] as const;

/** Formatting affordances for Visual mode; every action is a plain text edit. */
export default function FormatToolbar({ target, state, outlineShown = false }: Props) {
  const fmt = (action: Parameters<CodePaneHandle['format']>[0]) => () => target.current?.format(action);
  const level = state?.heading ?? null;
  const block = level ? LEVELS[Math.min(level, 4) - 1] : 'Body';
  const headingItems: MenuEntry[] = LEVELS.map((name, i) => ({
    id: name,
    label: name,
    role: 'radio',
    checked: level === i + 1,
    testId: `fmt-heading-${i + 1}`,
    onSelect: () => target.current?.format({ section: (i + 1) as 1 | 2 | 3 | 4 }),
  }));
  return (
    <span className="fmt" data-testid="format-toolbar">
      <button className="fmt__btn" {...tip('Bold', { mod: true, shift: false, alt: false, key: 'b' })} aria-label="Bold" aria-pressed={!!state?.bold} onClick={fmt('bold')} data-testid="fmt-bold"><IconBold /></button>
      <button className="fmt__btn" {...tip('Italic', { mod: true, shift: false, alt: false, key: 'i' })} aria-label="Italic" aria-pressed={!!state?.italic} onClick={fmt('italic')} data-testid="fmt-italic"><IconItalic /></button>
      <button className="fmt__btn" data-tip="Bulleted list" aria-label="Bulleted list" aria-pressed={!!state?.list} onClick={fmt('list')} data-testid="fmt-list"><IconListBullet /></button>
      <span className="fmt__sep" aria-hidden="true" />
      <MenuButton
        items={headingItems}
        label="Heading level"
        ariaLabel={`Heading level: ${block}`}
        className="fmt__menu"
        testId="fmt-heading"
        menuTestId="fmt-heading-menu"
        tip="Heading level"
        sheetTitle="Heading level"
      >
        <span className="fmt__menu-label">{block}</span><IconChevronDown />
      </MenuButton>
      {!outlineShown && <ContentsMenu target={target} />}
    </span>
  );
}

function ContentsMenu({ target }: Props) {
  // read when the menu opens: the offsets go stale with every edit
  const items = (): MenuEntry[] => {
    const outline = target.current?.getOutline() ?? [];
    if (!outline.length) return [{ kind: 'hint', label: 'No headings yet', standalone: true }];
    return outline.map((h, i) => ({
      id: `h${i}`,
      label: h.title,
      level: h.level - 1,
      testId: `outline-item-${h.line}`,
      onSelect: () => {
        const heading = target.current?.getOutline().find((x) => x.line === h.line);
        if (heading) target.current?.revealPos(heading.pos);
        else target.current?.gotoLine(h.line);
      },
    }));
  };
  return (
    <MenuButton items={items} label="Contents" className="fmt__menu" testId="outline-dropdown" menuTestId="outline-menu" tip="Contents" sheetTitle="Contents">
      <span className="fmt__menu-label">Contents</span><IconChevronDown />
    </MenuButton>
  );
}
