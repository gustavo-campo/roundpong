/**
 * Tiny synthesized sound effects (WebAudio, no assets).
 *
 * The context is created lazily and unlocked on the first user gesture
 * (pointer/key), per browser autoplay rules. Enabled state persists in
 * localStorage and defaults to on.
 */

export type SoundName =
  | 'click'
  | 'paddle'
  | 'wall'
  | 'serve'
  | 'scoreGood'
  | 'scoreBad'
  | 'zoneBoost'
  | 'zoneSlow'
  | 'ice'
  | 'fire'
  | 'mirror'
  | 'bonus'
  | 'energyLose'
  | 'energyGain'
  | 'setWin'
  | 'setLose'
  | 'matchWin'
  | 'matchLose';

const STORAGE_KEY = 'roundpong-sound-enabled';

function storageGet(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function storageSet(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* private mode: ignore */
  }
}

let enabled = storageGet(STORAGE_KEY) !== '0';
let ctx: AudioContext | null = null;
let master: GainNode | null = null;

export function isSoundEnabled(): boolean {
  return enabled;
}

export function setSoundEnabled(value: boolean): void {
  enabled = value;
  storageSet(STORAGE_KEY, value ? '1' : '0');
}

function ensureContext(): AudioContext | null {
  if (ctx) {
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  }
  const AudioCtor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtor) return null;
  ctx = new AudioCtor();
  master = ctx.createGain();
  master.gain.value = 0.5;
  master.connect(ctx.destination);
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}

// Unlock on the first gesture so later state-triggered sounds can play.
for (const ev of ['pointerdown', 'keydown'] as const) {
  window.addEventListener(ev, () => ensureContext(), { passive: true });
}

interface ToneOptions {
  at?: number;
  slideTo?: number;
  type?: OscillatorType;
  volume?: number;
}

function tone(freq: number, dur: number, opts: ToneOptions = {}): void {
  if (!ctx || !master) return;
  const start = ctx.currentTime + (opts.at ?? 0);
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = opts.type ?? 'square';
  osc.frequency.setValueAtTime(freq, start);
  if (opts.slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(1, opts.slideTo), start + dur);
  const vol = opts.volume ?? 0.12;
  gain.gain.setValueAtTime(vol, start);
  gain.gain.exponentialRampToValueAtTime(0.001, start + dur);
  osc.connect(gain).connect(master);
  osc.start(start);
  osc.stop(start + dur + 0.02);
}

function noise(dur: number, vol: number, filterFreq: number, at = 0): void {
  if (!ctx || !master) return;
  const start = ctx.currentTime + at;
  const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
  const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(filterFreq, start);
  filter.frequency.exponentialRampToValueAtTime(Math.max(40, filterFreq * 0.4), start + dur);
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(vol, start);
  gain.gain.exponentialRampToValueAtTime(0.001, start + dur);
  src.connect(filter).connect(gain).connect(master);
  src.start(start);
}

/** Play a named synthesized effect. No-op when sound is disabled/unavailable. */
export function playSound(name: SoundName): void {
  if (!enabled) return;
  if (!ensureContext() || !ctx) return;
  switch (name) {
    case 'click':
      tone(880, 0.05, { volume: 0.06 });
      break;
    case 'paddle':
      tone(220, 0.06, { volume: 0.14 });
      tone(440, 0.04, { volume: 0.05 });
      break;
    case 'wall':
      tone(165, 0.05, { type: 'triangle', volume: 0.09 });
      break;
    case 'serve':
      tone(520, 0.09, { type: 'triangle', slideTo: 780, volume: 0.08 });
      break;
    case 'scoreGood':
      tone(660, 0.09, { volume: 0.12 });
      tone(990, 0.14, { at: 0.09, volume: 0.12 });
      break;
    case 'scoreBad':
      tone(330, 0.18, { type: 'sawtooth', slideTo: 196, volume: 0.09 });
      break;
    case 'zoneBoost':
      tone(500, 0.18, { slideTo: 1200, volume: 0.1 });
      break;
    case 'zoneSlow':
      tone(900, 0.18, { slideTo: 300, volume: 0.1 });
      break;
    case 'ice':
      tone(1800, 0.12, { type: 'sine', slideTo: 2600, volume: 0.1 });
      tone(2400, 0.08, { type: 'sine', at: 0.06, volume: 0.07 });
      tone(3200, 0.1, { type: 'sine', at: 0.12, volume: 0.06 });
      break;
    case 'fire':
      noise(0.25, 0.16, 900);
      tone(180, 0.22, { type: 'sawtooth', slideTo: 60, volume: 0.1 });
      break;
    case 'mirror':
      for (let i = 0; i < 4; i++) {
        tone(i % 2 === 0 ? 700 : 1050, 0.06, { type: 'sine', at: i * 0.06, volume: 0.1 });
      }
      break;
    case 'bonus':
      [880, 1174, 1568].forEach((f, i) => tone(f, 0.08, { type: 'triangle', at: i * 0.07, volume: 0.11 }));
      break;
    case 'energyLose':
      tone(220, 0.12, { slideTo: 110, volume: 0.12 });
      noise(0.08, 0.07, 600);
      break;
    case 'energyGain':
      [659, 988].forEach((f, i) => tone(f, 0.09, { type: 'sine', at: i * 0.07, volume: 0.1 }));
      break;
    case 'setWin':
      [523, 659, 784].forEach((f, i) => tone(f, 0.1, { at: i * 0.09, volume: 0.11 }));
      break;
    case 'setLose':
      [392, 330, 262].forEach((f, i) => tone(f, 0.1, { type: 'triangle', at: i * 0.09, volume: 0.1 }));
      break;
    case 'matchWin':
      [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.13, { at: i * 0.11, volume: 0.12 }));
      tone(1318, 0.3, { at: 0.44, volume: 0.12 });
      break;
    case 'matchLose':
      [392, 330, 262, 196].forEach((f, i) => tone(f, 0.14, { type: 'triangle', at: i * 0.12, volume: 0.1 }));
      break;
  }
}
