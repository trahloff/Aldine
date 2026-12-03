import { useId, useRef, type HTMLAttributes, type ReactNode, type Ref } from 'react';

/** A sidebar panel: a 34px head with the panel's name and its own actions
 *  (24px ghost glyphs), over a body that scrolls on its own. Plugin panels get
 *  the same frame from the editor, with the head's actions element to fill. */
export default function Panel({ title, actions, children, bodyClassName, bodyRef, bodyProps, actionsRef }: {
  title: string;
  actions?: ReactNode;
  children?: ReactNode;
  /** The head's actions element, drawn even when empty (a plugin fills it). */
  actionsRef?: Ref<HTMLDivElement>;
  /** `panel__body--list` for a list whose rows draw their own inset. */
  bodyClassName?: string;
  bodyRef?: Ref<HTMLDivElement>;
  /** More for the body: a test id, the file tree's drop handlers. */
  bodyProps?: HTMLAttributes<HTMLDivElement> & Record<`data-${string}`, string | undefined>;
}) {
  const titleId = useId();
  return (
    <section className="panel" aria-labelledby={titleId}>
      <div className="panel__head">
        <h2 className="panel__title" id={titleId}>{title}</h2>
        {(actions || actionsRef) && <div className="panel__actions" ref={actionsRef}>{actions}</div>}
      </div>
      <div className={`panel__body${bodyClassName ? ` ${bodyClassName}` : ''}`} ref={bodyRef} {...bodyProps}>
        {children}
      </div>
    </section>
  );
}

/** A plugin's panel: the app's frame, the plugin's body and head actions,
 *  drawn into by `mount` once, when both elements exist. */
export function PluginPanelFrame({ title, mount }: { title: string; mount(body: HTMLElement, actions: HTMLElement): void }) {
  const actions = useRef<HTMLDivElement | null>(null);
  const mounted = useRef(false);
  return (
    <Panel
      title={title}
      actionsRef={(el) => { actions.current = el; }}
      bodyRef={(el) => {
        if (!el || mounted.current || !actions.current) return;
        mounted.current = true;
        mount(el, actions.current);
      }}
    />
  );
}
