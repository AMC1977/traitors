'use client';

/** Short synthesised sound effects (Web Audio API, no files). */

export type SoundName = 'reveal' | 'tick' | 'banish' | 'traitor' | 'faithful' | 'steal' | 'fanfare' | 'card' | 'open';

let ctx: AudioContext | null = null;

type WindowWithWebkit = Window & { webkitAudioContext?: typeof AudioContext };

export function audioReady(): boolean {
  return !!ctx && ctx.state === 'running';
}

/** Call from a user gesture. Resolves true when audio can play. */
export async function unlockAudio(): Promise<boolean> {
  try {
    if (!ctx) {
      const Ctor = window.AudioContext ?? (window as WindowWithWebkit).webkitAudioContext;
      if (!Ctor) return false;
      ctx = new Ctor();
    }
    if (ctx.state === 'suspended') await ctx.resume();
    return ctx.state === 'running';
  } catch {
    return false;
  }
}

function tone(
  c: AudioContext,
  freq: number,
  start: number,
  dur: number,
  opts: { type?: OscillatorType; gain?: number; slideTo?: number; attack?: number } = {},
) {
  const osc = c.createOscillator();
  const g = c.createGain();
  osc.type = opts.type ?? 'sine';
  osc.frequency.setValueAtTime(freq, start);
  if (opts.slideTo) osc.frequency.exponentialRampToValueAtTime(opts.slideTo, start + dur);
  const peak = opts.gain ?? 0.2;
  const attack = opts.attack ?? 0.01;
  g.gain.setValueAtTime(0.0001, start);
  g.gain.exponentialRampToValueAtTime(peak, start + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
  osc.connect(g).connect(c.destination);
  osc.start(start);
  osc.stop(start + dur + 0.05);
}

function noise(c: AudioContext, start: number, dur: number, gain = 0.15, lowpass = 1200) {
  const len = Math.floor(c.sampleRate * dur);
  const buf = c.createBuffer(1, len, c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = c.createBufferSource();
  src.buffer = buf;
  const f = c.createBiquadFilter();
  f.type = 'lowpass';
  f.frequency.value = lowpass;
  const g = c.createGain();
  g.gain.value = gain;
  src.connect(f).connect(g).connect(c.destination);
  src.start(start);
}

export function play(name: SoundName): void {
  if (!ctx || ctx.state !== 'running') return;
  const c = ctx;
  const t = c.currentTime + 0.02;
  switch (name) {
    case 'reveal':
      tone(c, 523.25, t, 0.35, { type: 'triangle' });
      tone(c, 659.25, t + 0.1, 0.35, { type: 'triangle' });
      tone(c, 783.99, t + 0.2, 0.6, { type: 'triangle' });
      break;
    case 'tick':
      tone(c, 1200, t, 0.06, { type: 'square', gain: 0.05 });
      break;
    case 'card':
      noise(c, t, 0.4, 0.08, 3000);
      tone(c, 220, t, 0.5, { type: 'sine', gain: 0.12, slideTo: 440 });
      break;
    case 'open':
      tone(c, 880, t, 0.12, { type: 'square', gain: 0.06 });
      tone(c, 1320, t + 0.12, 0.18, { type: 'square', gain: 0.06 });
      break;
    case 'banish':
      tone(c, 110, t, 1.2, { type: 'sawtooth', gain: 0.18, slideTo: 55 });
      noise(c, t, 0.6, 0.2, 400);
      tone(c, 220, t, 0.9, { type: 'sine', gain: 0.12, slideTo: 110 });
      break;
    case 'traitor':
      tone(c, 146.83, t, 1.4, { type: 'sawtooth', gain: 0.14 });
      tone(c, 155.56, t, 1.4, { type: 'sawtooth', gain: 0.12 });
      tone(c, 73.42, t, 1.6, { type: 'sine', gain: 0.25 });
      break;
    case 'faithful':
      tone(c, 392, t, 0.5, { type: 'sine', gain: 0.18 });
      tone(c, 493.88, t + 0.15, 0.6, { type: 'sine', gain: 0.16 });
      tone(c, 587.33, t + 0.3, 0.9, { type: 'sine', gain: 0.14 });
      break;
    case 'steal':
      tone(c, 900, t, 0.7, { type: 'triangle', gain: 0.15, slideTo: 120 });
      noise(c, t + 0.1, 0.5, 0.12, 2000);
      tone(c, 90, t + 0.6, 0.9, { type: 'sawtooth', gain: 0.15 });
      break;
    case 'fanfare': {
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((f, i) => tone(c, f, t + i * 0.14, 0.5, { type: 'triangle', gain: 0.16 }));
      tone(c, 1046.5, t + 0.6, 1.2, { type: 'triangle', gain: 0.16 });
      tone(c, 783.99, t + 0.6, 1.2, { type: 'triangle', gain: 0.12 });
      break;
    }
  }
}
