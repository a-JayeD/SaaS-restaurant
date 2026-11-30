// Earcons are synthesized with the Web Audio API (no audio files to download or cache), plus optional
// Bangla speech via speechSynthesis when a Bangla voice exists (FR-UX-05). Audio is never required.

type Earcon = 'newOrder' | 'ready' | 'changed' | 'success' | 'error';

let ctx: AudioContext | null = null;
let unlocked = false;

function getCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return null;
  if (!ctx) ctx = new AC();
  return ctx;
}

/** Browsers block audio until a user gesture; call from the first tap (done globally in providers). */
export function unlockAudio() {
  const c = getCtx();
  if (!c) return;
  if (c.state === 'suspended') void c.resume();
  unlocked = true;
}
export const isAudioUnlocked = () => unlocked && ctx?.state === 'running';

function tone(c: AudioContext, freq: number, start: number, dur: number, type: OscillatorType = 'sine', gain = 0.22) {
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.value = freq;
  g.gain.setValueAtTime(0.0001, c.currentTime + start);
  g.gain.exponentialRampToValueAtTime(gain, c.currentTime + start + 0.015);
  g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + start + dur);
  o.connect(g).connect(c.destination);
  o.start(c.currentTime + start);
  o.stop(c.currentTime + start + dur + 0.05);
}

const PATTERNS: Record<Earcon, (c: AudioContext) => void> = {
  newOrder: (c) => { tone(c, 880, 0, 0.18); tone(c, 1320, 0.2, 0.28); },
  ready: (c) => { tone(c, 660, 0, 0.14); tone(c, 880, 0.15, 0.14); tone(c, 1175, 0.3, 0.3); },
  changed: (c) => { tone(c, 990, 0, 0.25, 'triangle'); },
  success: (c) => { tone(c, 1046, 0, 0.3, 'sine', 0.16); },
  error: (c) => { tone(c, 196, 0, 0.18, 'square', 0.08); tone(c, 196, 0.24, 0.18, 'square', 0.08); },
};

let soundEnabled = true;
export function setSoundEnabled(v: boolean) {
  soundEnabled = v;
}

export function play(e: Earcon) {
  if (!soundEnabled) return;
  const c = getCtx();
  if (!c) return;
  if (c.state === 'suspended') void c.resume();
  try {
    PATTERNS[e](c);
  } catch {
    /* ignore */
  }
}

// ───────────── Speech ─────────────
let bnVoice: SpeechSynthesisVoice | null | undefined;
function findBnVoice(): SpeechSynthesisVoice | null {
  if (bnVoice !== undefined) return bnVoice;
  const voices = window.speechSynthesis?.getVoices() ?? [];
  bnVoice = voices.find((v) => /^bn(-|_)?(BD|IN)?/i.test(v.lang)) ?? null;
  return bnVoice;
}
if (typeof window !== 'undefined' && window.speechSynthesis) {
  window.speechSynthesis.onvoiceschanged = () => {
    bnVoice = undefined;
  };
}
export const hasBanglaVoice = () => typeof window !== 'undefined' && !!window.speechSynthesis && !!findBnVoice();

/** Speak Bangla if a Bangla voice exists, otherwise the English fallback (or nothing). */
export function speak(bn: string, en?: string) {
  const synth = typeof window !== 'undefined' ? window.speechSynthesis : undefined;
  if (!synth || !soundEnabled) return;
  const voice = findBnVoice();
  const text = voice ? bn : en;
  if (!text) return;
  const u = new SpeechSynthesisUtterance(text);
  if (voice) u.voice = voice;
  u.lang = voice ? voice.lang : 'en-US';
  u.rate = 0.95;
  synth.cancel();
  synth.speak(u);
}
