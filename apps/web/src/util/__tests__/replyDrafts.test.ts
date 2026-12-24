import { beforeEach, describe, expect, it, vi } from 'vitest';

const KEY = 'aldine.replyDrafts';
let kept: Map<string, string>;
let full = false;
/** The module as a page just loaded sees it. */
const load = async () => { vi.resetModules(); return import('../replyDrafts'); };
const thread = (id: string, person = 'ada', projectId = 'p') => ({ projectId, person, id, to: 'Bea', branch: 'main', everywhere: false });
const stored = (): { id: string; person: string; projectId: string; text: string; sending?: string; busy?: boolean }[] => JSON.parse(kept.get(KEY) ?? '[]');

describe('reply drafts', () => {
  beforeEach(() => {
    kept = new Map();
    full = false;
    vi.stubGlobal('window', { sessionStorage: {
      getItem: (k: string) => kept.get(k) ?? null,
      setItem: (k: string, v: string) => { if (full) throw new Error('quota'); kept.set(k, v); },
      removeItem: (k: string) => { kept.delete(k); },
    } });
  });

  it('are kept for the next page by project, thread and account, until sent or discarded', async () => {
    let m = await load();
    m.setReplyDraft(thread('x'), () => ({ text: 'Half ' }));
    m = await load();
    m.setReplyDraft(thread('x', 'bea'), () => ({ text: 'Mine' }));
    m.setReplyDraft(thread('x', 'ada', 'q'), () => ({ text: 'Other' }));
    expect(stored().map((d) => [d.projectId, d.person, d.text])).toEqual([['p', 'ada', 'Half '], ['p', 'bea', 'Mine'], ['q', 'ada', 'Other']]);
    m.setReplyDraft(thread('x', 'bea'), () => ({ text: '' }));
    m.setReplyDraft(thread('x', 'ada', 'q'), () => ({ busy: true }));
    m.setReplyDraft(thread('x', 'ada', 'q'), () => ({ text: '', busy: false, sent: true }));
    expect(stored().map((d) => d.text)).toEqual(['Half ']);
    m.clearReplyDrafts();
    expect(kept.has(KEY)).toBe(false);
  });

  it('one on its way as the page went is a draft again, unless it arrived', async () => {
    let m = await load();
    m.setReplyDraft(thread('x'), () => ({ text: 'Yes, it is.' }));
    m.setReplyDraft(thread('x'), () => ({ busy: true }));
    m = await load();
    const [d] = stored();
    expect(d).toMatchObject({ text: 'Yes, it is.', sending: 'Yes, it is.' });
    expect(d.busy).toBeUndefined();
    const draft = { ...thread('x'), text: d.text, busy: false, sending: d.sending };
    m.settleReply(draft, ['Something else']);
    expect(stored()).toHaveLength(1);
    m.settleReply(draft, ['Yes, it is.']);
    expect(kept.has(KEY)).toBe(false);
  });

  it('one that got no answer may have arrived; an earlier reply in the same words does not count', async () => {
    const m = await load();
    m.setReplyDraft(thread('x'), () => ({ text: 'Done.' }));
    m.setReplyDraft(thread('x'), () => ({ busy: true, after: 1 }));
    // the reload ends the request before the page goes
    m.setReplyDraft(thread('x'), () => ({ busy: false, sending: 'Done.' }));
    const [d] = stored() as (ReturnType<typeof stored>[number] & { after: number })[];
    expect(d).toMatchObject({ text: 'Done.', sending: 'Done.', after: 1 });
    const draft = { ...thread('x'), text: d.text, busy: false, sending: d.sending, after: d.after };
    m.settleReply(draft, ['Done.', '']);
    expect(stored()).toHaveLength(1);
    m.settleReply(draft, ['Done.', '', 'Done.']);
    expect(kept.has(KEY)).toBe(false);
  });

  it('keep what fits, the one being written first', async () => {
    const m = await load();
    m.setReplyDraft(thread('a'), () => ({ text: 'a'.repeat(150_000) }));
    m.setReplyDraft(thread('b'), () => ({ text: 'b'.repeat(100_000) }));
    expect(stored().map((d) => d.id)).toEqual(['b']);
    m.setReplyDraft(thread('a'), (now) => ({ text: `${now.text}!` }));
    expect(stored().map((d) => d.id)).toEqual(['a']);
  });

  it('work without storage, and leave no older text behind when it is full', async () => {
    let m = await load();
    m.setReplyDraft(thread('x'), () => ({ text: 'One' }));
    full = true;
    m.setReplyDraft(thread('x'), () => ({ text: 'One two' }));
    expect(kept.has(KEY)).toBe(false);
    vi.stubGlobal('window', { get sessionStorage() { throw new Error('blocked'); } });
    m = await load();
    let seen = '';
    m.setReplyDraft(thread('x'), () => ({ text: 'Kept here' }));
    m.setReplyDraft(thread('x'), (now) => { seen = now.text; return {}; });
    expect(seen).toBe('Kept here');
  });

  it('ignore what is not theirs in the storage', async () => {
    kept.set(KEY, JSON.stringify([{ id: 'x' }]));
    const m = await load();
    m.setReplyDraft(thread('y'), () => ({ text: 'Fine' }));
    expect(stored().map((d) => d.id)).toEqual(['y']);
  });
});
