/**
 * Speaks the pieces of a paper one after the other through the browser's own
 * voices. Each piece is an utterance of its own: some browsers stop a voice
 * after fifteen seconds. Pausing stops the voice, and playing begins the piece
 * again: pause() of speechSynthesis does nothing on Android and never comes
 * back in some desktop browsers.
 */
import { runAt, spokenText, type Piece } from './reader';

export type Voice = Pick<SpeechSynthesisVoice, 'name' | 'lang' | 'localService' | 'default' | 'voiceURI'>;
export type Synth = Pick<SpeechSynthesis, 'getVoices' | 'speak' | 'cancel' | 'resume' | 'speaking'>;
/** To the other tabs: one browser has one voice at a time. */
export type Tabs = Pick<BroadcastChannel, 'postMessage' | 'addEventListener' | 'removeEventListener'>;

export const RATES = [0.75, 1, 1.25, 1.5, 2] as const;
/** A voice that has not begun by then never will. */
const SILENT_MS = 6000;
/** How long the voice of before may take to fall silent. */
const FREE_MS = 1500;
/** How long after that another tab may still be falling silent: cancel() there also takes what was asked for here, as the voice of a browser has one queue for all its tabs. */
const YIELD_MS = 1500;
const BEGINS = 'begins';

const norm = (lang: string) => lang.toLowerCase().replace(/_/g, '-');
const primary = (lang: string) => norm(lang).split('-')[0];

/** Whether the text stays on the device. Firefox on Linux calls none of its voices local but one named "default", and all of them are (SpeechDispatcherService.cpp). */
export const isLocal = (v: Voice): boolean => v.localService || v.voiceURI.startsWith('urn:moz-tts:speechd:');
/** The voices that can read a language, the best first: those on the device, in the same region, the system's own. eSpeak has each voice a hundred times over, "English (America)+Andy": the plain one goes before. */
export function voicesFor<V extends Voice>(voices: readonly V[], lang: string): V[] {
  const rank = (v: V) => (isLocal(v) ? 0 : 8) + (norm(v.lang) === norm(lang) ? 0 : 4) + (v.default ? 0 : 2) + (v.name.includes('+') ? 1 : 0);
  return voices.filter((v) => primary(v.lang) === primary(lang)).map((v, i) => ({ v, i })).sort((a, b) => rank(a.v) - rank(b.v) || a.i - b.i).map(({ v }) => v);
}
/** The voice for a piece: the chosen one, or for words in another language one of that language. A paper read by a voice on the device never goes to another one. */
export function voiceFor<V extends Voice>(voices: readonly V[], chosen: V, lang: string): V {
  if (primary(chosen.lang) === primary(lang)) return chosen;
  const best = voicesFor(voices, lang)[0];
  return best && (isLocal(best) || !isLocal(chosen)) ? best : chosen;
}

export class Speaker {
  /** The piece that is spoken, or is next. */
  at = 0;
  isPlaying = false;
  /** The run of it the voice is in, where the browser says so; -1 when not known. */
  run = -1;
  /** Why it stopped by itself: the browser was asked to speak and did not begin, or another tab began. */
  stopped: 'silent' | 'elsewhere' | null = null;
  rate = 1;
  voice: SpeechSynthesisVoice | null = null;
  /** Tells an event of a piece that was given up from one of this. */
  private turn = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** Until when a piece that is taken away is asked for again, once. */
  private again = 0;
  /** Kept, or some browsers forget to say when it ends. */
  private utterance: SpeechSynthesisUtterance | null = null;

  constructor(private pieces: Piece[], private synth: Synth, private make: (text: string) => SpeechSynthesisUtterance, private onChange: () => void, private tabs: Tabs | null = null) {}

  /** Gives way to other tabs until the function it returns is called, which also ends the voice. */
  open(): () => void {
    const heard = (e: MessageEvent) => { if (e.data === BEGINS && this.isPlaying) { this.stopped = 'elsewhere'; this.pause(); } };
    this.tabs?.addEventListener('message', heard);
    return () => { this.tabs?.removeEventListener('message', heard); this.pause(); };
  }

  private stop() {
    this.turn++;
    clearTimeout(this.timer);
    this.run = -1;
    if (this.utterance) { this.utterance = null; this.synth.cancel(); }
  }
  private speak() {
    this.stop();
    const piece = this.pieces[this.at];
    if (!this.voice || !piece) { this.isPlaying = false; return; }
    const { turn } = this;
    const failed = (e?: { error?: string }) => {
      if (turn !== this.turn) return;
      if (/^(?:canceled|interrupted)$/.test(e?.error ?? '') && Date.now() < this.again) { this.again = 0; this.utterance = null; this.speak(); return; }
      this.stop(); this.isPlaying = false; this.stopped = 'silent'; this.onChange();
    };
    const isNow = () => turn === this.turn;
    const voice = voiceFor(this.synth.getVoices(), this.voice, piece.lang);
    const u = this.make(spokenText(piece));
    u.voice = voice;
    u.lang = voice.lang;
    u.rate = this.rate;
    const begun = () => clearTimeout(this.timer);
    u.onstart = () => { if (isNow()) begun(); };
    u.onboundary = (e) => {
      if (!isNow()) return;
      begun();
      const run = runAt(piece, e.charIndex);
      if (run !== this.run) { this.run = run; this.onChange(); }
    };
    u.onend = () => {
      if (!isNow()) return;
      begun();
      this.utterance = null;
      this.run = -1;
      if (this.at + 1 < this.pieces.length) { this.at++; this.speak(); } else this.isPlaying = false;
      this.onChange();
    };
    u.onerror = failed;
    const begin = (left: number) => {
      // one that was given up may go on for a moment
      if (this.synth.speaking && left > 0) { this.timer = setTimeout(() => begin(left - 50), 50); return; }
      this.timer = setTimeout(() => failed(), SILENT_MS);
      this.utterance = u;
      // a pause of another page of this browser would hold it back
      this.synth.resume();
      this.synth.speak(u);
    };
    begin(FREE_MS);
  }

  play(from = this.at) {
    this.at = Math.max(0, Math.min(this.pieces.length - 1, from));
    if (!this.isPlaying) { this.again = Date.now() + YIELD_MS; this.tabs?.postMessage(BEGINS); }
    this.isPlaying = true;
    this.stopped = null;
    this.speak();
    this.onChange();
  }
  pause() {
    this.isPlaying = false;
    this.stop();
    this.onChange();
  }
  /** To another piece; the voice goes on from there when it speaks. */
  move(to: number) {
    const at = Math.max(0, Math.min(this.pieces.length - 1, to));
    if (this.isPlaying) { this.play(at); return; }
    this.at = at;
    this.onChange();
  }
  /** With the piece from its beginning when it is being spoken. */
  set(how: { rate?: number; voice?: SpeechSynthesisVoice | null }) {
    Object.assign(this, how);
    if (this.isPlaying) this.play();
  }
}
