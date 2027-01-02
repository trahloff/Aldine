import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Piece } from '../reader';
import { isLocal, Speaker, voiceFor, voicesFor, type Tabs } from '../speaker';

const voice = (name: string, lang: string, localService = true) => ({ name, lang, localService, default: false, voiceURI: name }) as SpeechSynthesisVoice;
const ANNA = voice('Anna', 'en-US');
const KATE = voice('Kate', 'en_GB');
const CLOUD = voice('Cloud', 'en-US', false);
const JEAN = voice('Jean', 'fr-FR');
const LUC = voice('Luc', 'fr-FR', false);
const text = (words: string, lang = 'en-US'): Piece => ({ lang, runs: [{ kind: 'text', text: words }] });
const PIECES: Piece[] = [text('One.'), { lang: 'en-US', runs: [{ kind: 'text', text: 'With ' }, { kind: 'math', text: 'x squared', look: '' }, { kind: 'text', text: ' in it.' }] }, text('Three.')];

type Said = SpeechSynthesisUtterance & { text: string };
function fake(voices: SpeechSynthesisVoice[] = [ANNA]) {
  const said: Said[] = [];
  const synth = { speaking: false, getVoices: () => voices, resume: vi.fn(), cancel: vi.fn(() => { synth.speaking = false; }), speak: vi.fn((u: SpeechSynthesisUtterance) => { said.push(u as Said); }) };
  const call = (on: 'onstart' | 'onend' | 'onerror' | 'onboundary', u: Said = said.at(-1)!, event = {}) => (u[on] as ((e: unknown) => void) | null)?.(event);
  return { synth, said, call };
}
const speakerOf = ({ synth }: ReturnType<typeof fake>, pieces = PIECES, tabs: Tabs | null = null) => {
  const changed = vi.fn();
  const s = new Speaker(pieces, synth, (words) => ({ text: words }) as SpeechSynthesisUtterance, changed, tabs);
  s.voice = synth.getVoices()[0] ?? null;
  return { s, changed };
};

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe('the voices', () => {
  it('are those of the language, one on the device first', () => {
    expect(voicesFor([CLOUD, JEAN, KATE, ANNA], 'en-US').map((v) => v.name)).toEqual(['Anna', 'Kate', 'Cloud']);
    expect(voicesFor([CLOUD, JEAN], 'de')).toEqual([]);
  });
  it('of Firefox on Linux are on the device, although it does not say so, and the plain one goes first', () => {
    const speechd = (name: string) => ({ ...voice(name, 'en-US', false), voiceURI: `urn:moz-tts:speechd:${name}?en-US` });
    const all = [CLOUD, speechd('English (America)+Andy'), speechd('English (America)')];
    expect(all.map(isLocal)).toEqual([false, true, true]);
    expect(voicesFor(all, 'en-US').map((v) => v.name)).toEqual(['English (America)', 'English (America)+Andy', 'Cloud']);
  });
  it('change for words in another language, but never from the device to the network', () => {
    expect(voiceFor([ANNA, JEAN], ANNA, 'fr')).toBe(JEAN);
    expect(voiceFor([ANNA, LUC], ANNA, 'fr')).toBe(ANNA);
    expect(voiceFor([CLOUD, LUC], CLOUD, 'fr')).toBe(LUC);
    expect(voiceFor([ANNA, KATE], KATE, 'en-US')).toBe(KATE);
  });
});

describe('the speaker', () => {
  it('says nothing by itself, and then one piece after the other', () => {
    const f = fake();
    const { s } = speakerOf(f);
    expect(f.synth.speak).not.toHaveBeenCalled();
    s.move(0);
    s.set({ rate: 1.5 });
    expect(f.synth.speak).not.toHaveBeenCalled();
    s.play();
    expect(f.said[0]).toMatchObject({ text: 'One.', rate: 1.5, voice: ANNA, lang: 'en-US' });
    f.call('onend');
    expect([s.at, f.said.at(-1)!.text]).toEqual([1, 'With x squared in it.']);
    f.call('onboundary', undefined, { charIndex: 6 });
    expect(s.run).toBe(1);
    f.call('onend');
    f.call('onend');
    expect([s.at, s.isPlaying, s.run, f.said.length]).toEqual([2, false, -1, 3]);
  });
  it('begins the piece again after a pause, and does not listen to one it gave up', () => {
    const f = fake();
    const { s } = speakerOf(f);
    s.play();
    const first = f.said[0];
    s.pause();
    expect(f.synth.cancel).toHaveBeenCalledTimes(1);
    f.call('onerror', first, { error: 'canceled' });
    f.call('onend', first);
    expect([s.at, s.isPlaying, s.stopped]).toEqual([0, false, null]);
    s.move(1);
    expect(f.said).toHaveLength(1);
    s.play();
    expect(f.said[1].text).toBe('With x squared in it.');
    s.move(99);
    expect([s.at, f.said[2].text]).toEqual([2, 'Three.']);
  });
  it('waits for the voice of before to fall silent, but not for ever', () => {
    const f = fake();
    const { s } = speakerOf(f);
    f.synth.speaking = true;
    s.play();
    vi.advanceTimersByTime(200);
    expect(f.said).toHaveLength(0);
    f.synth.speaking = false;
    vi.advanceTimersByTime(60);
    expect(f.said).toHaveLength(1);
    s.pause();
    f.synth.speaking = true;
    s.play();
    vi.advanceTimersByTime(1600);
    expect(f.said).toHaveLength(2);
    // given up before it began
    s.pause();
    f.synth.speaking = true;
    s.play();
    s.pause();
    vi.advanceTimersByTime(5000);
    expect(f.said).toHaveLength(2);
  });
  it('says that no voice begins', () => {
    const f = fake();
    const { s } = speakerOf(f);
    s.play();
    f.call('onstart');
    vi.advanceTimersByTime(20_000);
    expect(s.isPlaying).toBe(true);
    s.play(1);
    vi.advanceTimersByTime(7000);
    expect([s.isPlaying, s.stopped]).toEqual([false, 'silent']);
    s.play(1);
    expect(s.stopped).toBe(null);
    f.call('onerror', undefined, { error: 'synthesis-failed' });
    expect([s.isPlaying, s.stopped]).toEqual([false, 'silent']);
  });
  it('does not play without a voice', () => {
    const f = fake([]);
    const { s } = speakerOf(f);
    s.play();
    expect([s.isPlaying, f.said.length]).toEqual([false, 0]);
  });
  it('asks once more when a tab that gives way takes its first words along', () => {
    const f = fake();
    const { s } = speakerOf(f);
    s.play();
    f.call('onerror', f.said.at(-1), { error: 'canceled' });
    expect(f.said.map((u) => u.text)).toEqual(['One.', 'One.']);
    expect([s.isPlaying, s.stopped]).toEqual([true, null]);
    expect(f.synth.cancel).not.toHaveBeenCalled();
    f.call('onerror', f.said.at(-1), { error: 'canceled' });
    expect([f.said.length, s.isPlaying, s.stopped]).toEqual([2, false, 'silent']);
    s.play();
    vi.advanceTimersByTime(2000);
    f.call('onerror', f.said.at(-1), { error: 'interrupted' });
    expect([f.said.length, s.stopped]).toEqual([3, 'silent']);
  });
  it('gives way to another tab, and ends when it is closed', () => {
    const open = new Set<{ hear: Set<(e: MessageEvent) => void> }>();
    const tab = (): Tabs => {
      const own = { hear: new Set<(e: MessageEvent) => void>() };
      open.add(own);
      return {
        postMessage: (data: unknown) => { for (const o of open) if (o !== own) for (const h of o.hear) h({ data } as MessageEvent); },
        addEventListener: (_: string, h: unknown) => { own.hear.add(h as (e: MessageEvent) => void); },
        removeEventListener: (_: string, h: unknown) => { own.hear.delete(h as (e: MessageEvent) => void); },
      } as Tabs;
    };
    const [f, g] = [fake(), fake()];
    const [one, two] = [speakerOf(f, PIECES, tab()).s, speakerOf(g, PIECES, tab()).s];
    const close = one.open();
    two.open();
    one.play();
    expect(two.stopped).toBe(null);
    two.play();
    expect([one.isPlaying, one.stopped, two.isPlaying]).toEqual([false, 'elsewhere', true]);
    one.play();
    expect([one.stopped, two.isPlaying, two.stopped]).toEqual([null, false, 'elsewhere']);
    close();
    expect([one.isPlaying, f.synth.speaking]).toEqual([false, false]);
  });
});
