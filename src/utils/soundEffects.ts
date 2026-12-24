import { useGameStore } from '../stores/useGameStore';

// Lightweight Web Audio API procedural SFX + Foley:
// - Single shared Master Gain -> DynamicsCompressor bus (prevents clipping on multi-hits/fireworks)
// - Pre-baked reusable 1s noise AudioBuffer (zero per-call Float32Array allocation / GC spikes)
// - Per-SFX voice throttling + subtle organic pitch jitter for natural non-robotic feel
type WinAudio = Window & { __holidayAudioCtx?: AudioContext };
let ctx: AudioContext | null = null;
let masterBus: AudioNode | null = null;
let cachedNoiseBuf: AudioBuffer | null = null;
const lastPlayedAt: Record<string, number> = {};

if (typeof window !== 'undefined') {
  const prev = (window as WinAudio).__holidayAudioCtx;
  if (prev) {
    prev.close().catch(() => {});
    (window as WinAudio).__holidayAudioCtx = undefined;
  }
}

export function getSharedAudioContext(): AudioContext | null {
  if (typeof window === 'undefined' || !useGameStore.getState().sfxEnabled) return null;
  if (!ctx) {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    ctx = new AudioCtx();
    masterBus = null;
    cachedNoiseBuf = null;
    (window as WinAudio).__holidayAudioCtx = ctx;
  }
  if (ctx.state === 'suspended') {
    ctx.resume().catch(() => {});
  }
  return ctx;
}

function getMasterOut(ac: AudioContext): AudioNode {
  if (masterBus) return masterBus;
  const gain = ac.createGain();
  gain.gain.value = 0.92;
  const comp = ac.createDynamicsCompressor();
  comp.threshold.value = -10;
  comp.knee.value = 14;
  comp.ratio.value = 6;
  comp.attack.value = 0.004;
  comp.release.value = 0.14;
  gain.connect(comp);
  comp.connect(ac.destination);
  masterBus = gain;
  return masterBus;
}

function getNoiseBuffer(ac: AudioContext): AudioBuffer {
  if (cachedNoiseBuf && cachedNoiseBuf.sampleRate === ac.sampleRate) return cachedNoiseBuf;
  const len = Math.max(1, Math.floor(ac.sampleRate * 1.0));
  const buf = ac.createBuffer(1, len, ac.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  cachedNoiseBuf = buf;
  return buf;
}

function canTrigger(key: string, minGapMs: number): boolean {
  const now = performance.now();
  const prev = lastPlayedAt[key] ?? 0;
  if (now - prev < minGapMs) return false;
  lastPlayedAt[key] = now;
  return true;
}

function jitter(span: number): number {
  return 1 + (Math.random() * 2 - 1) * span;
}

function playTone(
  ac: AudioContext,
  freq: number,
  startOffset: number,
  dur: number,
  vol: number,
  type: OscillatorType = 'triangle',
  endFreq?: number,
  lowpassHz?: number
) {
  const t0 = ac.currentTime + startOffset;
  const osc = ac.createOscillator();
  const gain = ac.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (endFreq !== undefined) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), t0 + dur);
  }
  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.linearRampToValueAtTime(vol, t0 + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

  if (lowpassHz !== undefined) {
    const lp = ac.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(lowpassHz, t0);
    osc.connect(lp);
    lp.connect(gain);
  } else {
    osc.connect(gain);
  }
  gain.connect(getMasterOut(ac));
  osc.start(t0);
  osc.stop(t0 + dur + 0.02);
}

function playNoise(ac: AudioContext, dur: number, vol: number, freq: number, q = 1.2, offset = 0) {
  const buf = getNoiseBuffer(ac);
  const src = ac.createBufferSource();
  src.buffer = buf;
  const filter = ac.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = freq;
  filter.Q.value = q;
  const gain = ac.createGain();
  const t0 = ac.currentTime + offset;
  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.linearRampToValueAtTime(vol, t0 + Math.min(0.012, dur * 0.25));
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  src.connect(filter);
  filter.connect(gain);
  gain.connect(getMasterOut(ac));
  const sliceStart = Math.random() * Math.max(0.01, buf.duration - dur - 0.02);
  src.start(t0, sliceStart, dur + 0.015);
}

export function playGiftOpenSfx() {
  const ac = getSharedAudioContext();
  if (!ac || !canTrigger('gift', 65)) return;
  const j = jitter(0.03);
  const notes = [1046.5, 1318.5, 1568.0, 2093.0];
  notes.forEach((n, i) => playTone(ac, n * j, i * 0.052, 0.28, 0.08, 'triangle'));
}

export function playTreeLightSfx() {
  const ac = getSharedAudioContext();
  if (!ac || !canTrigger('tree', 150)) return;
  const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5, 1568.0];
  notes.forEach((n, i) => playTone(ac, n, i * 0.072, 0.54, 0.072, 'sine'));
}

export function playBellSfx() {
  const ac = getSharedAudioContext();
  if (!ac || !canTrigger('bell', 70)) return;
  const j = jitter(0.025);
  playTone(ac, 698.5 * j, 0, 1.05, 0.1, 'sine');
  playTone(ac, 1397.0 * j, 0, 0.72, 0.05, 'sine');
  playTone(ac, 2095.5 * j, 0, 0.42, 0.032, 'triangle');
  playTone(ac, 698.5 * j, 0.32, 0.95, 0.078, 'sine');
}

export function playTrainWhistleSfx() {
  const ac = getSharedAudioContext();
  if (!ac || !canTrigger('whistle', 180)) return;
  for (const offset of [0, 0.27]) {
    playTone(ac, 587.3, offset, 0.22, 0.05, 'triangle', 582, 2200);
    playTone(ac, 739.99, offset, 0.22, 0.04, 'sine', 734);
  }
}

export function playSnowballThrowSfx() {
  const ac = getSharedAudioContext();
  if (!ac || !canTrigger('throw', 45)) return;
  const j = jitter(0.08);
  playNoise(ac, 0.13, 0.085, 1350 * j, 1.05);
  playTone(ac, 360 * j, 0, 0.095, 0.036, 'sine', 155 * j);
}

export function playSnowballHitSfx() {
  const ac = getSharedAudioContext();
  if (!ac || !canTrigger('hit', 45)) return;
  const j = jitter(0.09);
  playNoise(ac, 0.15, 0.125, 680 * j, 0.85);
  playNoise(ac, 0.06, 0.065, 2200 * j, 1.4, 0.01);
  playTone(ac, 165 * j, 0, 0.09, 0.05, 'triangle', 72 * j);
}

export function playPetHappySfx() {
  const ac = getSharedAudioContext();
  if (!ac || !canTrigger('pet', 90)) return;
  const j = jitter(0.06);
  playTone(ac, 660 * j, 0, 0.09, 0.072, 'sine', 880 * j);
  playTone(ac, 880 * j, 0.1, 0.14, 0.08, 'triangle', 1175 * j);
}

export function playToyClackSfx() {
  const ac = getSharedAudioContext();
  if (!ac || !canTrigger('clack', 55)) return;
  const j = jitter(0.07);
  playTone(ac, 320 * j, 0, 0.06, 0.075, 'triangle', 140 * j);
  playNoise(ac, 0.048, 0.055, 1750 * j, 1.7);
}

export function playDoorShutSfx() {
  const ac = getSharedAudioContext();
  if (!ac || !canTrigger('door', 150)) return;
  // Bedroom door wooden latch thud ("cạch")
  playTone(ac, 118, 0, 0.18, 0.13, 'triangle', 48);
  playNoise(ac, 0.12, 0.1, 420, 1.0);
  playNoise(ac, 0.035, 0.075, 1900, 2.0, 0.06);
}

export function playSwitchSfx() {
  const ac = getSharedAudioContext();
  if (!ac || !canTrigger('switch', 60)) return;
  playTone(ac, 520, 0, 0.058, 0.058, 'square', 760, 1800);
  playTone(ac, 780, 0.065, 0.06, 0.055, 'triangle', 640);
}

export function playDialogueBlipSfx(pitch = 420) {
  const ac = getSharedAudioContext();
  if (!ac || !canTrigger('blip', 35)) return;
  const j = jitter(0.06);
  playTone(ac, pitch * j, 0, 0.036, 0.02, 'triangle', pitch * j * 0.88);
}

export function playMagicCastSfx() {
  const ac = getSharedAudioContext();
  if (!ac || !canTrigger('magic', 70)) return;
  const j = jitter(0.04);
  playTone(ac, 440 * j, 0, 0.28, 0.048, 'sine', 880 * j);
  playTone(ac, 659.25 * j, 0.055, 0.3, 0.04, 'triangle', 1318.5 * j);
}

export function playSmokePopSfx() {
  const ac = getSharedAudioContext();
  if (!ac || !canTrigger('smoke', 90)) return;
  const j = jitter(0.06);
  playNoise(ac, 0.26, 0.13, 420 * j, 0.65);
  playTone(ac, 230 * j, 0, 0.16, 0.065, 'sawtooth', 62 * j, 900);
}

export function playClimaxFanfareSfx() {
  const ac = getSharedAudioContext();
  if (!ac || !canTrigger('fanfare', 250)) return;
  const chord = [523.25, 659.25, 783.99, 1046.5, 1318.5];
  chord.forEach((n, i) => playTone(ac, n, i * 0.068, 0.95, 0.062, 'triangle'));
}
