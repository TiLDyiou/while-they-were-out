import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useGameStore } from '../../stores/useGameStore';
import { setPianoExclusiveLock } from '../../utils/ambientMusic';
import {
  getSharedAudioContext,
  playClimaxFanfareSfx,
  playGiftOpenSfx,
  playSmokePopSfx,
  playTreeLightSfx,
} from '../../utils/soundEffects';

// Touch devices always play in landscape: use a wide, short board so lanes are thumb sized
const TOUCH_BOARD = isMobileTouchPlatform();
const BOARD_W = TOUCH_BOARD ? 600 : 360;
const BOARD_H = TOUCH_BOARD ? 380 : 520;
const LANES = 4;
const LANE_W = BOARD_W / LANES;
const HIT_Y = BOARD_H - 76;
const DURATION = 45.0;
const MAX_FAILS = 3;

const PC_KEYS_EASY = ['A', 'S', 'D', 'F', 'J', 'K', 'L', 'E'] as const;
const PC_KEYS_ALL = ['W', 'E', 'R', 'A', 'S', 'D', 'F', 'G', 'H', 'J', 'K', 'L'] as const;
// Bonus item keys on PC: strictly outside home row ASDFGHJKL (and disjoint from normal beat keys W/E/R!)
const PC_BONUS_KEYS = ['Q', 'T', 'Y', 'U', 'I', 'O', 'P', 'Z', 'X', 'C', 'V', 'B', 'N', 'M'] as const;
const PC_KEY_CODE_SET = new Set(PC_KEYS_ALL.map((k) => `Key${k}`));

const PIANO_TRACK_URL = '/audio/magic-piano.mp3?v=7';
const TRACK_SHIFT_SEC = 2.2; // 1:36.0 -> 1:38.2 extra lead so player listens ~2.5s before Tile #1 enters top!
const TRACK_LEAD_IN_SEC = 1.8 + TRACK_SHIFT_SEC; // 4.0s total lead-in to exact 1:40.0 downbeat
const FALL_SPEED_PC = 275;
// Mobile: ~1.5s from board top to hit line, so timing windows are wider in seconds
const FALL_SPEED_MOBILE = 200;

// Refined hammer-attack timestamps + real dominant MIDI pitch contour across 1:40 -> 2:25 (+1.8s lead-in)
const PC_NOTES: ReadonlyArray<readonly [number, number]> = [
  [1.899, 78], [3.627, 74], [4.747, 74], [5.587, 74], [6.437, 67], [8.069, 74], [9.457, 69],
  [10.927, 81], [11.772, 81], [12.871, 81], [13.663, 78], [15.363, 81], [16.493, 74], [17.626, 71],
  [18.447, 71], [19.836, 78], [20.747, 76], [22.926, 78], [24.346, 85], [25.797, 78], [27.697, 78],
  [28.829, 81], [29.702, 81], [31.681, 78], [33.317, 81], [34.45, 74], [35.605, 71], [36.388, 71],
  [37.81, 78], [38.707, 79], [40.057, 71], [40.916, 76], [42.278, 85], [43.699, 78], [44.839, 81],
];

// Mobile: 46 refined hammer-attack strikes + real MIDI pitch contour
const MOBILE_NOTES: ReadonlyArray<readonly [number, number]> = [
  [1.899, 78], [3.627, 74], [4.153, 78], [4.747, 74], [5.877, 67], [6.437, 67], [8.069, 74], [9.457, 69],
  [10.927, 81], [11.772, 81], [13.138, 88], [13.663, 78], [14.847, 71], [15.363, 81], [15.975, 78], [16.493, 74],
  [17.626, 71], [18.447, 71], [19.836, 78], [20.747, 76], [22.096, 71], [22.926, 78], [24.346, 85], [25.797, 78],
  [26.347, 76], [27.697, 78], [28.829, 81], [29.702, 81], [30.273, 74], [31.117, 88], [31.681, 78], [32.786, 71],
  [33.317, 81], [33.882, 78], [34.45, 74], [35.605, 71], [36.388, 71], [37.81, 78], [38.707, 79], [40.057, 71],
  [40.916, 76], [42.278, 85], [42.905, 73], [43.699, 78], [44.253, 73], [44.839, 81],
];

let cachedTrackRaw: ArrayBuffer | null = null;
let cachedTrackRawPromise: Promise<ArrayBuffer | null> | null = null;
let cachedDecodedPCM: AudioBuffer | null = null;
let cachedDecodePromise: Promise<AudioBuffer | null> | null = null;
// Module-level handover handle so victory piano tail continues fading smoothly INTO the lighting cutscene!
let activeCarryoverTrack: MainTrackBus | null = null;

export function stopCarryoverPianoTrack(fadeSec = 0.5) {
  const bus = activeCarryoverTrack;
  activeCarryoverTrack = null;
  if (!bus) {
    if (!useGameStore.getState().magicTilesOpen) {
      setPianoExclusiveLock(false, 220);
    }
    return;
  }
  setPianoExclusiveLock(true);
  try {
    const t0 = bus.ac.currentTime;
    bus.gateGain.gain.cancelScheduledValues(t0);
    bus.gateGain.gain.setValueAtTime(Math.max(0.0001, bus.gateGain.gain.value), t0);
    bus.gateGain.gain.linearRampToValueAtTime(0.0001, t0 + fadeSec);
    window.setTimeout(() => {
      try {
        bus.src.stop();
        bus.src.disconnect();
      } catch {
        // ignore
      }
      try {
        bus.tailSrc?.stop();
        bus.tailSrc?.disconnect();
      } catch {
        // ignore
      }
      if (!useGameStore.getState().magicTilesOpen && !activeCarryoverTrack) {
        setPianoExclusiveLock(false, 280);
      }
    }, Math.round(fadeSec * 1000) + 50);
  } catch {
    if (!useGameStore.getState().magicTilesOpen) {
      setPianoExclusiveLock(false, 220);
    }
  }
}

function fetchPianoTrackBytes(): Promise<ArrayBuffer | null> {
  if (cachedTrackRaw) return Promise.resolve(cachedTrackRaw);
  if (!cachedTrackRawPromise) {
    cachedTrackRawPromise = fetch(PIANO_TRACK_URL)
      .then((res) => (res.ok ? res.arrayBuffer() : null))
      .then((buf) => {
        cachedTrackRaw = buf;
        return buf;
      })
      .catch(() => null);
  }
  return cachedTrackRawPromise;
}

// Pre-decode full piano track into uncompressed PCM AudioBuffer in RAM for < 5ms event-gated latency!
function ensureDecodedPianoPCM(ac: AudioContext): Promise<AudioBuffer | null> {
  if (cachedDecodedPCM) return Promise.resolve(cachedDecodedPCM);
  if (!cachedDecodePromise) {
    cachedDecodePromise = fetchPianoTrackBytes()
      .then((raw) => (raw ? ac.decodeAudioData(raw.slice(0)) : null))
      .then((decoded) => {
        cachedDecodedPCM = decoded;
        return decoded;
      })
      .catch(() => {
        cachedDecodePromise = null;
        return null;
      });
  }
  return cachedDecodePromise;
}

function triggerMicroHaptic(ms = 8) {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(ms);
    }
  } catch {
    // ignore unsupported environments
  }
}

function isMobileTouchPlatform(): boolean {
  if (typeof window === 'undefined') return false;
  const ua = navigator.userAgent || '';
  if (/Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua)) return true;
  if (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) return true;
  const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  const fine = window.matchMedia?.('(any-pointer: fine)').matches ?? false;
  return coarse && !fine;
}

// Subtle, warm harmonic piano-hammer strike matched to the exact MIDI pitch of the tapped tile (<5ms latency!)
function playHarmonicPianoAccent(midi: number, strong = false) {
  const ac = getSharedAudioContext();
  if (!ac || !useGameStore.getState().sfxEnabled) return;
  const t0 = ac.currentTime;
  const freq = 440 * Math.pow(2, (midi - 69) / 12);

  // Soft felt hammer body
  const thump = ac.createOscillator();
  const tGain = ac.createGain();
  thump.type = 'triangle';
  thump.frequency.setValueAtTime(strong ? 220 : 185, t0);
  thump.frequency.exponentialRampToValueAtTime(72, t0 + 0.036);
  tGain.gain.setValueAtTime(0.0001, t0);
  tGain.gain.linearRampToValueAtTime(strong ? 0.074 : 0.056, t0 + 0.003);
  tGain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.044);
  thump.connect(tGain);
  tGain.connect(ac.destination);
  thump.start(t0);
  thump.stop(t0 + 0.05);

  // Harmonic piano string shimmer tuned to the exact melody note so early/on-beat taps feel crisp & musical
  const osc = ac.createOscillator();
  const oGain = ac.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(freq, t0);
  oGain.gain.setValueAtTime(0.0001, t0);
  oGain.gain.linearRampToValueAtTime(strong ? 0.064 : 0.048, t0 + 0.005);
  oGain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.22);
  osc.connect(oGain);
  oGain.connect(ac.destination);
  osc.start(t0);
  osc.stop(t0 + 0.24);
}

interface MainTrackBus {
  ac: AudioContext;
  src: AudioBufferSourceNode;
  tailSrc?: AudioBufferSourceNode;
  gateGain: GainNode;
  filter: BiquadFilterNode;
}

type ItemKind = 'none' | 'heal_one' | 'reset_fails';

interface Tile {
  id: number;
  lane: number;
  hitTime: number;
  midi: number;
  sliceDur: number;
  holdDur: number;
  headY: number;
  len: number;
  speed: number;
  keyLabel: string;
  code: string;
  state: 'falling' | 'holding' | 'hit_fade' | 'done' | 'missed';
  hitFade: number;
  itemKind: ItemKind;
}

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  color: string;
}

interface LaneFlash {
  lane: number;
  y: number;
  color: string;
  life: number;
}

interface Shockwave {
  x: number;
  y: number;
  r: number;
  maxR: number;
  color: string;
  life: number;
  maxLife: number;
}

interface FloatingText {
  text: string;
  x: number;
  y: number;
  color: string;
  life: number;
  maxLife: number;
}

interface AmbientMote {
  x: number;
  y: number;
  r: number;
  vy: number;
  phase: number;
  color: string;
}

type Phase = 'ready' | 'playing' | 'failed' | 'won';

function buildPianoChart(pcMode: boolean): Tile[] {
  const notes = pcMode ? PC_NOTES : MOBILE_NOTES;
  const speed = pcMode ? FALL_SPEED_PC : FALL_SPEED_MOBILE;
  const tiles: Tile[] = [];

  let nextId = 1;
  let lastLane = 2;
  let prevMidi = notes[0][1];
  let prevKey = '';
  let prevKey2 = '';

  for (let i = 0; i < notes.length; i++) {
    const [rawTime, midi] = notes[i];
    const hitTime = rawTime + TRACK_SHIFT_SEC;
    const nextRaw = notes[i + 1]?.[0];
    const nextHit = nextRaw !== undefined ? nextRaw + TRACK_SHIFT_SEC : undefined;
    const sliceDur = nextHit !== undefined ? Math.max(0.32, nextHit - hitTime) : 4.95;
    const gap = Math.max(0.45, sliceDur);

    // Pitch-contour mapping + ergonomic alternating left-right finger flow!
    let lane = lastLane;
    if (i === 0) {
      lane = 2;
    } else {
      const diff = midi - prevMidi;
      if (diff >= 5) {
        lane = Math.min(LANES - 1, lastLane + 2);
      } else if (diff > 0) {
        lane = lastLane < LANES - 1 ? lastLane + 1 : 2;
      } else if (diff <= -5) {
        lane = Math.max(0, lastLane - 2);
      } else if (diff < 0) {
        lane = lastLane > 0 ? lastLane - 1 : 1;
      } else {
        // Repeated pitch: alternate ergonomically (1<->2 or 0<->1 / 3<->2) so fingers never jam
        lane = lastLane === 0 ? 1 : lastLane === 3 ? 2 : lastLane === 1 ? 2 : 1;
      }
      if (lane === lastLane) {
        lane = lastLane >= 2 ? lastLane - 1 : lastLane + 1;
      }
    }
    lastLane = lane;
    prevMidi = midi;

    let keyLabel = '';
    let code = '';
    if (pcMode) {
      const pool = hitTime < TRACK_LEAD_IN_SEC + 10.0 ? PC_KEYS_EASY : PC_KEYS_ALL;
      const choices = pool.filter((k) => k !== prevKey && k !== prevKey2);
      keyLabel = choices[Math.floor(Math.random() * choices.length)] ?? pool[0];
      code = `Key${keyLabel}`;
      prevKey2 = prevKey;
      prevKey = keyLabel;
    }

    const holdDur = pcMode
      ? Math.max(0.32, Math.min(0.68, gap - 0.34))
      : Math.min(0.42, gap);

    const len = pcMode ? Math.max(82, Math.round(holdDur * speed)) : 96;

    tiles.push({
      id: nextId++,
      lane,
      hitTime,
      midi,
      sliceDur,
      holdDur,
      headY: -999,
      len,
      speed,
      keyLabel,
      code,
      state: 'falling',
      hitFade: 1,
      itemKind: 'none',
    });
  }

  // Pass 2: Spawn bonus items strictly in lanes with full vertical clearance from ALL notes & other items
  const baseNotes = tiles.slice();
  const bonusLen = pcMode ? 108 : 86;
  const bonusSpan = bonusLen / speed;
  const clearPadSec = 0.24;
  let prevBonusKey = '';

  const isLaneClear = (targetLane: number, startT: number, endT: number) => {
    for (let j = 0; j < tiles.length; j++) {
      const other = tiles[j];
      if (other.lane !== targetLane) continue;
      const otherStart = other.hitTime;
      const otherEnd = other.hitTime + other.len / other.speed;
      if (startT < otherEnd + clearPadSec && endT + clearPadSec > otherStart) {
        return false;
      }
    }
    return true;
  };

  for (let i = 0; i < baseNotes.length; i++) {
    const note = baseNotes[i];
    const bonusTime = note.hitTime + 0.56;
    if (note.hitTime < TRACK_LEAD_IN_SEC + 10.0 || bonusTime >= DURATION + TRACK_LEAD_IN_SEC - 0.6) {
      continue;
    }
    const r = Math.random();
    let bonusKind: ItemKind = 'none';
    if (r < 0.05) bonusKind = 'reset_fails';
    else if (r < 0.20) bonusKind = 'heal_one';
    if (bonusKind === 'none') continue;

    // Prefer lanes other than the current note's lane, shuffled for variety
    const candidateLanes = [0, 1, 2, 3].filter((l) => l !== note.lane);
    for (let k = candidateLanes.length - 1; k > 0; k--) {
      const swap = Math.floor(Math.random() * (k + 1));
      [candidateLanes[k], candidateLanes[swap]] = [candidateLanes[swap], candidateLanes[k]];
    }
    candidateLanes.push(note.lane);

    const bonusLane = candidateLanes.find((l) => isLaneClear(l, bonusTime, bonusTime + bonusSpan));
    if (bonusLane === undefined) continue;

    let bonusKey = '';
    if (pcMode) {
      const keyChoices = PC_BONUS_KEYS.filter((k) => k !== prevBonusKey);
      bonusKey = keyChoices[Math.floor(Math.random() * keyChoices.length)] ?? PC_BONUS_KEYS[0];
      prevBonusKey = bonusKey;
    }

    tiles.push({
      id: nextId++,
      lane: bonusLane,
      hitTime: bonusTime,
      midi: note.midi,
      sliceDur: 0.2,
      holdDur: 0.2,
      headY: -999,
      len: bonusLen,
      speed,
      keyLabel: bonusKey,
      code: bonusKey ? `Key${bonusKey}` : '',
      state: 'falling',
      hitFade: 1,
      itemKind: bonusKind,
    });
  }

  return tiles.sort((a, b) => a.hitTime - b.hitTime);
}

function HolidaySoulGem({
  intact,
  gemIdx,
  pulseKey,
}: {
  intact: boolean;
  gemIdx: number;
  pulseKey: number;
}) {
  return (
    <div
      key={intact ? `on_${pulseKey}` : `off_${gemIdx}`}
      className={`relative flex h-5 w-5 items-center justify-center transition-transform duration-200 ${
        intact ? 'scale-100' : 'scale-90 opacity-30'
      }`}
      aria-hidden="true"
    >
      <img
        src={
          intact
            ? '/ui/adventure/minimap_icon_jewel_yellow.png'
            : '/ui/adventure/minimap_icon_jewel_white.png'
        }
        alt=""
        draggable={false}
        className="h-4.5 w-4.5 object-contain"
      />
    </div>
  );
}

function drawStarburst(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
  points: number
) {
  ctx.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const angle = (i * Math.PI) / points - Math.PI / 2;
    const x = cx + Math.cos(angle) * r;
    const y = cy + Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

export function MagicTilesModal() {
  const open = useGameStore((s) => s.magicTilesOpen);
  const setMagicTilesOpen = useGameStore((s) => s.setMagicTilesOpen);
  const markZoneDone = useGameStore((s) => s.markZoneDone);
  const triggerCutscene = useGameStore((s) => s.triggerCutscene);

  const pcMode = useMemo(() => !isMobileTouchPlatform(), []);

  const [phase, setPhase] = useState<Phase>('ready');
  const [isReplay, setIsReplay] = useState(false);
  const [timeLeft, setTimeLeft] = useState(DURATION);
  const [fails, setFails] = useState(0);
  const [combo, setCombo] = useState(0);
  const [healPulse, setHealPulse] = useState(0);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const phaseRef = useRef<Phase>('ready');
  const timeLeftRef = useRef(DURATION);
  const failsRef = useRef(0);
  const comboRef = useRef(0);
  const lastCompleteGraceMsRef = useRef(0);
  const songOriginAudioRef = useRef<number | null>(null);
  const songOriginPerfRef = useRef(0);
  const pcmBufferRef = useRef<AudioBuffer | null>(cachedDecodedPCM);
  const mainTrackRef = useRef<MainTrackBus | null>(null);
  const activePointersRef = useRef<Map<number, number>>(new Map());
  const tilesRef = useRef<Tile[]>([]);
  const sparksRef = useRef<Spark[]>([]);
  const flashesRef = useRef<LaneFlash[]>([]);
  const shockwavesRef = useRef<Shockwave[]>([]);
  const floatingTextsRef = useRef<FloatingText[]>([]);
  const hitRecoilRef = useRef(0);
  const laneFlareRef = useRef([0, 0, 0, 0]);
  const heldKeysRef = useRef<Set<string>>(new Set());
  const winTimeoutRef = useRef<number | null>(null);
  const lastHudSyncRef = useRef(0);

  const ambientMotes = useMemo<AmbientMote[]>(() => {
    const palette = ['#fde68a', '#fef3c7', '#fed7aa', '#bae6fd'];
    return Array.from({ length: 28 }, (_, i) => ({
      x: (i * 53 + 17) % BOARD_W,
      y: (i * 91 + 29) % BOARD_H,
      r: 0.9 + (i % 4) * 0.55,
      vy: 10 + (i % 5) * 4.5,
      phase: i * 0.85,
      color: palette[i % palette.length],
    }));
  }, []);

  const stopMainTrack = useCallback((fadeSec = 0.14) => {
    const bus = mainTrackRef.current ?? activeCarryoverTrack;
    mainTrackRef.current = null;
    activeCarryoverTrack = null;
    if (!bus) {
      if (!useGameStore.getState().magicTilesOpen) {
        setPianoExclusiveLock(false, 180);
      }
      return;
    }
    setPianoExclusiveLock(true);
    try {
      const t0 = bus.ac.currentTime;
      bus.gateGain.gain.cancelScheduledValues(t0);
      bus.gateGain.gain.setValueAtTime(Math.max(0.0001, bus.gateGain.gain.value), t0);
      bus.gateGain.gain.linearRampToValueAtTime(0.0001, t0 + fadeSec);
      window.setTimeout(() => {
        try {
          bus.src.stop();
          bus.src.disconnect();
        } catch {
          // ignore
        }
        try {
          bus.tailSrc?.stop();
          bus.tailSrc?.disconnect();
        } catch {
          // ignore
        }
        if (
          !useGameStore.getState().magicTilesOpen &&
          !mainTrackRef.current &&
          !activeCarryoverTrack
        ) {
          setPianoExclusiveLock(false, 260);
        }
      }, Math.round(fadeSec * 1000) + 45);
    } catch {
      if (!useGameStore.getState().magicTilesOpen) {
        setPianoExclusiveLock(false, 180);
      }
    }
  }, []);

  // Start ONE single continuous PCM stream with a clean linear 0 -> 0.76 fade-in across 4.0s!
  const startMainTrack = useCallback(
    (buf: AudioBuffer) => {
      setPianoExclusiveLock(true);
      stopMainTrack(0.05);
      setPianoExclusiveLock(true);
      if (!useGameStore.getState().sfxEnabled) return;
      const ac = getSharedAudioContext();
      if (!ac) return;

      const t0 = ac.currentTime + 0.02;
      const src = ac.createBufferSource();
      src.buffer = buf;

      const filter = ac.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(16000, t0);

      // Clean, simple linear fade-in starting right from 0 across the full 4.0s intro lead
      const introGain = ac.createGain();
      introGain.gain.value = 0;
      introGain.gain.setValueAtTime(0, ac.currentTime);
      introGain.gain.setValueAtTime(0, t0);
      introGain.gain.linearRampToValueAtTime(0.76, t0 + 4.0);

      const gateGain = ac.createGain();
      gateGain.gain.setValueAtTime(1.0, t0);

      src.connect(filter);
      filter.connect(introGain);
      introGain.connect(gateGain);
      gateGain.connect(ac.destination);

      songOriginAudioRef.current = t0;
      songOriginPerfRef.current = performance.now() / 1000 + 0.02;
      src.start(t0, 0);

      const bus: MainTrackBus = {
        ac,
        src,
        gateGain,
        filter,
      };
      mainTrackRef.current = bus;
      src.onended = () => {
        if (mainTrackRef.current === bus && !bus.tailSrc) {
          mainTrackRef.current = null;
        }
        if (activeCarryoverTrack === bus && !bus.tailSrc) {
          activeCarryoverTrack = null;
          if (!useGameStore.getState().magicTilesOpen) {
            setPianoExclusiveLock(false, 220);
          }
        }
      };
    },
    [stopMainTrack]
  );

  // Subtle harmonic piano-key strike accent on hit without jarring volume jumps
  const triggerNoteHitAudio = useCallback((tile: Tile, currentCombo: number, strong = false) => {
    playHarmonicPianoAccent(tile.midi, strong);
    const bus = mainTrackRef.current;
    if (!bus) return;
    const t0 = bus.ac.currentTime;
    const targetGain = Math.min(0.96, 0.9 + currentCombo * 0.004);
    bus.gateGain.gain.setTargetAtTime(targetGain, t0, 0.06);
  }, []);

  const triggerHitJuice = useCallback((lane: number, y: number, color: string, strong = false) => {
    const cx = lane * LANE_W + LANE_W * 0.5;
    laneFlareRef.current[lane] = 1.0;
    hitRecoilRef.current = strong ? 4.5 : 3.0;
    shockwavesRef.current.push({
      x: cx,
      y,
      r: 12,
      maxR: strong ? 64 : 48,
      color,
      life: 0.28,
      maxLife: 0.28,
    });
    flashesRef.current.push({ lane, y, color, life: strong ? 0.34 : 0.26 });
  }, []);

  const spawnSparks = useCallback((x: number, y: number, color: string, count = 14) => {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 65 + Math.random() * 145;
      sparksRef.current.push({
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd - 45,
        life: 0.44 + Math.random() * 0.28,
        maxLife: 0.72,
        color,
      });
    }
  }, []);

  const collectBonusItem = useCallback(
    (tile: Tile, yPos: number) => {
      tile.state = 'hit_fade';
      tile.hitFade = 1;
      lastCompleteGraceMsRef.current = performance.now();
      const nextCombo = comboRef.current + 1;
      comboRef.current = nextCombo;
      setCombo(nextCombo);
      if (!pcMode) triggerMicroHaptic(10);

      if (tile.itemKind === 'heal_one') {
        failsRef.current = Math.max(0, failsRef.current - 1);
        setFails(failsRef.current);
        setHealPulse((n) => n + 1);
        playGiftOpenSfx();
        triggerHitJuice(tile.lane, yPos, '#4ade80', true);
        spawnSparks(tile.lane * LANE_W + LANE_W * 0.5, yPos, '#4ade80', 24);
        floatingTextsRef.current.push({
          text: 'Hồi một tinh thể',
          x: BOARD_W * 0.5,
          y: Math.max(70, yPos - 24),
          color: '#86efac',
          life: 0.95,
          maxLife: 0.95,
        });
      } else if (tile.itemKind === 'reset_fails') {
        failsRef.current = 0;
        setFails(0);
        setHealPulse((n) => n + 1);
        playTreeLightSfx();
        triggerHitJuice(tile.lane, yPos, '#fde047', true);
        spawnSparks(tile.lane * LANE_W + LANE_W * 0.5, yPos, '#fde047', 30);
        spawnSparks(tile.lane * LANE_W + LANE_W * 0.5, yPos, '#fb923c', 18);
        floatingTextsRef.current.push({
          text: 'Hồi đầy tinh thể',
          x: BOARD_W * 0.5,
          y: Math.max(70, yPos - 24),
          color: '#fef08a',
          life: 1.1,
          maxLife: 1.1,
        });
      }
    },
    [pcMode, spawnSparks, triggerHitJuice]
  );

  const recordFail = useCallback(
    (lane: number, y: number, label?: string) => {
      if (phaseRef.current !== 'playing') return;
      const nextFails = Math.min(MAX_FAILS, failsRef.current + 1);
      failsRef.current = nextFails;
      comboRef.current = 0;
      setFails(nextFails);
      setCombo(0);
      flashesRef.current.push({ lane, y, color: '#ef4444', life: 0.35 });
      if (label) {
        floatingTextsRef.current.push({
          text: label,
          x: lane * LANE_W + LANE_W * 0.5,
          y: Math.max(48, y - 28),
          color: '#fca5a5',
          life: 0.72,
          maxLife: 0.72,
        });
      }
      playSmokePopSfx();

      if (nextFails >= MAX_FAILS) {
        stopMainTrack(0.16);
        phaseRef.current = 'failed';
        heldKeysRef.current.clear();
        activePointersRef.current.clear();
        setPhase('failed');
      }
    },
    [stopMainTrack]
  );

  const resetAndStart = useCallback(() => {
    if (winTimeoutRef.current) {
      window.clearTimeout(winTimeoutRef.current);
      winTimeoutRef.current = null;
    }
    stopMainTrack(0.06);
    heldKeysRef.current.clear();
    activePointersRef.current.clear();
    tilesRef.current = buildPianoChart(pcMode);
    sparksRef.current = [];
    flashesRef.current = [];
    shockwavesRef.current = [];
    floatingTextsRef.current = [];
    hitRecoilRef.current = 0;
    laneFlareRef.current = [0, 0, 0, 0];
    timeLeftRef.current = DURATION;
    failsRef.current = 0;
    comboRef.current = 0;
    lastCompleteGraceMsRef.current = 0;

    const ac = getSharedAudioContext();
    songOriginAudioRef.current = ac ? ac.currentTime : null;
    songOriginPerfRef.current = performance.now() / 1000;

    phaseRef.current = 'playing';
    setTimeLeft(DURATION);
    setFails(0);
    setCombo(0);
    setHealPulse(0);
    setPhase('playing');

    const readyBuf = pcmBufferRef.current ?? cachedDecodedPCM;
    if (readyBuf) {
      startMainTrack(readyBuf);
    } else if (ac) {
      ensureDecodedPianoPCM(ac).then((buf) => {
        if (buf) {
          pcmBufferRef.current = buf;
          if (phaseRef.current === 'playing') startMainTrack(buf);
        }
      });
    }
  }, [pcMode, startMainTrack, stopMainTrack]);

  const closeModal = useCallback(() => {
    if (winTimeoutRef.current) {
      window.clearTimeout(winTimeoutRef.current);
      winTimeoutRef.current = null;
    }
    stopMainTrack(0.14);
    heldKeysRef.current.clear();
    activePointersRef.current.clear();
    phaseRef.current = 'ready';
    setMagicTilesOpen(false);
  }, [setMagicTilesOpen, stopMainTrack]);

  // Pre-fetch raw MP3 bytes once on app mount so opening the spellbook has zero download lag!
  useEffect(() => {
    fetchPianoTrackBytes();
  }, []);

  // Pre-decode uncompressed PCM AudioBuffer in RAM as soon as the modal opens (<5ms tap latency!)
  useEffect(() => {
    if (!open) return;
    setPianoExclusiveLock(true);
    fetchPianoTrackBytes();
    const ac = getSharedAudioContext();
    if (ac) {
      if (ac.state === 'suspended') ac.resume().catch(() => {});
      ensureDecodedPianoPCM(ac).then((buf) => {
        if (buf) pcmBufferRef.current = buf;
      });
    }
    return () => {
      // If we just won, hand over the piano tail so it fades out smoothly INSIDE the lighting cutscene!
      if (phaseRef.current === 'won' && mainTrackRef.current) {
        activeCarryoverTrack = mainTrackRef.current;
        mainTrackRef.current = null;
      } else {
        stopMainTrack(0.1);
      }
    };
  }, [open, stopMainTrack]);

  // Reset & release pointer lock whenever modal opens
  useEffect(() => {
    if (!open) {
      if (winTimeoutRef.current) {
        window.clearTimeout(winTimeoutRef.current);
        winTimeoutRef.current = null;
      }
      heldKeysRef.current.clear();
      return;
    }

    heldKeysRef.current.clear();
    tilesRef.current = [];
    sparksRef.current = [];
    flashesRef.current = [];
    shockwavesRef.current = [];
    floatingTextsRef.current = [];
    hitRecoilRef.current = 0;
    laneFlareRef.current = [0, 0, 0, 0];
    timeLeftRef.current = DURATION;
    failsRef.current = 0;
    comboRef.current = 0;
    phaseRef.current = 'ready';
    setTimeLeft(DURATION);
    setFails(0);
    setCombo(0);
    setHealPulse(0);
    setPhase('ready');
    setIsReplay(useGameStore.getState().zonesDone.mageCorner);

    if (document.pointerLockElement) {
      document.exitPointerLock?.();
    }
    const lockSafety = window.setTimeout(() => {
      if (document.pointerLockElement) {
        document.exitPointerLock?.();
      }
    }, 60);

    return () => {
      window.clearTimeout(lockSafety);
      if (winTimeoutRef.current) {
        window.clearTimeout(winTimeoutRef.current);
        winTimeoutRef.current = null;
      }
      heldKeysRef.current.clear();
    };
  }, [open]);

  // Keyboard handling for PC hold mode + Escape close + Space/Enter start
  useEffect(() => {
    if (!open) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Escape') {
        e.preventDefault();
        closeModal();
        return;
      }

      if (phaseRef.current === 'ready' || phaseRef.current === 'failed') {
        if (!e.repeat && (e.code === 'Space' || e.code === 'Enter')) {
          e.preventDefault();
          resetAndStart();
        }
        return;
      }

      if (!pcMode || phaseRef.current !== 'playing') return;
      if (e.code === 'Space') {
        e.preventDefault();
      }
      heldKeysRef.current.add(e.code);
      if (e.repeat) return;

      // 1. Tighter rhythm-game vertical hit window + FIFO priority (earliest / lowest tile first!)
      const catchTile = tilesRef.current
        .filter(
          (t) =>
            t.state === 'falling' &&
            t.itemKind === 'none' &&
            t.code === e.code &&
            t.headY >= HIT_Y - 56 &&
            t.headY <= HIT_Y + 46
        )
        .sort((a, b) => a.hitTime - b.hitTime)[0];

      if (catchTile) {
        catchTile.state = 'holding';
        const isExactBeat = Math.abs(catchTile.headY - HIT_Y) <= 22;
        triggerNoteHitAudio(catchTile, comboRef.current, isExactBeat);
        triggerHitJuice(catchTile.lane, HIT_Y, isExactBeat ? '#fef08a' : '#fbbf24', isExactBeat);
        spawnSparks(catchTile.lane * LANE_W + LANE_W * 0.5, HIT_Y, '#fde047', isExactBeat ? 22 : 14);
        return;
      }

      // 2. Special bonus items on PC require pressing their displayed off-home-row letter key!
      const bonusTile = tilesRef.current
        .filter(
          (t) =>
            t.state === 'falling' &&
            t.itemKind !== 'none' &&
            t.code === e.code &&
            t.headY >= HIT_Y - 82 &&
            t.headY <= HIT_Y + 62
        )
        .sort((a, b) => a.hitTime - b.hitTime)[0];

      if (bonusTile) {
        collectBonusItem(bonusTile, HIT_Y);
        return;
      }

      if (e.code === 'Space') return;

      const isHoldingAny = tilesRef.current.some((t) => t.state === 'holding');
      if (
        PC_KEY_CODE_SET.has(e.code) &&
        !isHoldingAny &&
        performance.now() - lastCompleteGraceMsRef.current > 180
      ) {
        // Check if player pressed the right key for an upcoming note way too early!
        const earlyTile = tilesRef.current
          .filter(
            (t) =>
              t.state === 'falling' &&
              t.itemKind === 'none' &&
              t.code === e.code &&
              t.headY > 0 &&
              t.headY < HIT_Y - 56
          )
          .sort((a, b) => a.hitTime - b.hitTime)[0];
        recordFail(earlyTile ? earlyTile.lane : 0, HIT_Y, earlyTile ? 'Quá sớm!' : 'Sai phím!');
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      heldKeysRef.current.delete(e.code);
    };

    const onBlur = () => {
      heldKeysRef.current.clear();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [open, pcMode, closeModal, resetAndStart, recordFail, collectBonusItem, triggerNoteHitAudio, triggerHitJuice, spawnSparks]);

  // Multi-touch (pointerId) touch_down handler with generous invisible hitbox & FIFO priority!
  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.stopPropagation();
    if (phaseRef.current !== 'playing') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const lx = ((e.clientX - rect.left) / rect.width) * BOARD_W;
    const ly = ((e.clientY - rect.top) / rect.height) * BOARD_H;
    const lane = Math.max(0, Math.min(LANES - 1, Math.floor(lx / LANE_W)));

    if (pcMode) return;

    // Mobile FIFO: pick the lowest/earliest unhit tile in this lane within tighter early/late timing bounds
    const candidate = tilesRef.current
      .filter((t) => {
        const earlyMargin = t.itemKind !== 'none' ? 92 : 72;
        const lateMargin = t.itemKind !== 'none' ? 70 : 56;
        return (
          t.state === 'falling' &&
          t.lane === lane &&
          t.headY >= HIT_Y - earlyMargin &&
          t.headY <= HIT_Y + lateMargin
        );
      })
      .sort((a, b) => a.hitTime - b.hitTime)[0];

    if (candidate) {
      activePointersRef.current.set(e.pointerId, candidate.id);
      if (candidate.itemKind !== 'none') {
        collectBonusItem(candidate, Math.min(HIT_Y, Math.max(80, ly)));
        return;
      }
      candidate.state = 'hit_fade';
      candidate.hitFade = 1;
      const nextCombo = comboRef.current + 1;
      comboRef.current = nextCombo;
      setCombo(nextCombo);
      const tapY = Math.max(HIT_Y - 56, Math.min(HIT_Y + 35, ly));
      const isExactBeat = Math.abs(candidate.headY - HIT_Y) <= 26;
      triggerNoteHitAudio(candidate, nextCombo, isExactBeat);
      triggerMicroHaptic(8);
      triggerHitJuice(lane, tapY, isExactBeat ? '#fef08a' : '#fde047', isExactBeat);
      spawnSparks(lane * LANE_W + LANE_W * 0.5, tapY, '#fde047', isExactBeat ? 22 : 14);
      if (isExactBeat && nextCombo > 0 && nextCombo % 3 === 0) {
        floatingTextsRef.current.push({
          text: nextCombo >= 9 ? 'Tuyệt vời!' : 'Chuẩn phách!',
          x: lane * LANE_W + LANE_W * 0.5,
          y: tapY - 32,
          color: '#fef08a',
          life: 0.65,
          maxLife: 0.65,
        });
      }
    } else {
      const earlyMobile = tilesRef.current.some(
        (t) => t.state === 'falling' && t.lane === lane && t.headY > 0 && t.headY < HIT_Y - 72
      );
      recordFail(lane, ly, earlyMobile ? 'Quá sớm!' : 'Trượt nhịp!');
    }
  };

  const handleCanvasPointerRelease = (e: React.PointerEvent<HTMLCanvasElement>) => {
    activePointersRef.current.delete(e.pointerId);
  };

  // Main 60fps audio-clock-synced simulation + Warm Holiday Canvas renderer
  useEffect(() => {
    if (!open) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = BOARD_W * dpr;
    canvas.height = BOARD_H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    let rafId = 0;
    let lastTs = performance.now();

    const draw = (nowMs: number) => {
      const tSec = nowMs * 0.001;

      const bg = ctx.createLinearGradient(0, 0, 0, BOARD_H);
      bg.addColorStop(0, '#0c162b');
      bg.addColorStop(0.55, '#15233d');
      bg.addColorStop(1, '#1f2438');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, BOARD_W, BOARD_H);

      const aura = ctx.createRadialGradient(
        BOARD_W * 0.5,
        BOARD_H * 0.44,
        14,
        BOARD_W * 0.5,
        BOARD_H * 0.44,
        200
      );
      aura.addColorStop(0, 'rgba(251, 191, 36, 0.18)');
      aura.addColorStop(0.55, 'rgba(217, 119, 6, 0.07)');
      aura.addColorStop(1, 'rgba(12, 22, 43, 0)');
      ctx.fillStyle = aura;
      ctx.fillRect(0, 0, BOARD_W, BOARD_H);

      for (const m of ambientMotes) {
        const twinkle = 0.35 + 0.65 * Math.abs(Math.sin(tSec * 1.4 + m.phase));
        ctx.save();
        ctx.globalAlpha = twinkle * 0.58;
        ctx.fillStyle = m.color;
        ctx.beginPath();
        ctx.arc(m.x, m.y, m.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      ctx.save();
      ctx.translate(BOARD_W * 0.5, BOARD_H * 0.44);
      ctx.globalAlpha = 0.14;
      ctx.strokeStyle = '#fde68a';
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.arc(0, 0, 120, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = '#f59e0b';
      ctx.beginPath();
      ctx.arc(0, 0, 100, 0, Math.PI * 2);
      ctx.stroke();

      ctx.save();
      ctx.rotate(tSec * 0.18);
      ctx.strokeStyle = '#fde68a';
      ctx.strokeRect(-70, -70, 140, 140);
      ctx.restore();

      ctx.save();
      ctx.rotate(-tSec * 0.15 + Math.PI / 4);
      ctx.strokeStyle = '#fed7aa';
      ctx.strokeRect(-70, -70, 140, 140);
      ctx.restore();

      ctx.beginPath();
      ctx.arc(0, 0, 46, 0, Math.PI * 2);
      ctx.strokeStyle = '#fde68a';
      ctx.stroke();
      ctx.restore();

      ctx.strokeStyle = 'rgba(251, 191, 36, 0.25)';
      ctx.lineWidth = 1.4;
      for (let i = 1; i < LANES; i++) {
        const x = i * LANE_W;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, BOARD_H);
        ctx.stroke();
      }

      const lineY = HIT_Y + hitRecoilRef.current;
      const lineAura = ctx.createLinearGradient(0, lineY - 18, 0, lineY + 18);
      lineAura.addColorStop(0, 'rgba(251, 191, 36, 0)');
      lineAura.addColorStop(0.5, hitRecoilRef.current > 0.6 ? 'rgba(254, 240, 138, 0.52)' : 'rgba(253, 224, 71, 0.28)');
      lineAura.addColorStop(1, 'rgba(251, 191, 36, 0)');
      ctx.fillStyle = lineAura;
      ctx.fillRect(0, lineY - 18, BOARD_W, 36);

      ctx.strokeStyle = hitRecoilRef.current > 0.6 ? '#fffbeb' : '#fde047';
      ctx.lineWidth = pcMode ? 2.8 : 2.2;
      ctx.beginPath();
      ctx.moveTo(0, lineY);
      ctx.lineTo(BOARD_W, lineY);
      ctx.stroke();

      for (let i = 0; i < LANES; i++) {
        const cx = i * LANE_W + LANE_W * 0.5;
        const flare = laneFlareRef.current[i];

        if (flare > 0.02) {
          const beam = ctx.createLinearGradient(0, 0, 0, lineY);
          beam.addColorStop(0, 'rgba(253, 224, 71, 0)');
          beam.addColorStop(0.65, `rgba(251, 191, 36, ${flare * 0.22})`);
          beam.addColorStop(1, `rgba(254, 240, 138, ${flare * 0.45})`);
          ctx.fillStyle = beam;
          ctx.fillRect(i * LANE_W + 3, 0, LANE_W - 6, lineY);
        }

        ctx.save();
        ctx.translate(cx, lineY);
        ctx.rotate(Math.PI / 4);
        ctx.fillStyle = flare > 0.15 ? '#fef08a' : '#3b2414';
        ctx.strokeStyle = flare > 0.15 ? '#ffffff' : '#fde68a';
        ctx.lineWidth = flare > 0.15 ? 2.2 : 1.5;
        const rs = (pcMode ? 7 : 5) * (1 + flare * 0.65);
        ctx.fillRect(-rs, -rs, rs * 2, rs * 2);
        ctx.strokeRect(-rs, -rs, rs * 2, rs * 2);
        ctx.restore();
      }

      for (const fl of flashesRef.current) {
        ctx.fillStyle =
          fl.color === '#ef4444'
            ? `rgba(239, 68, 68, ${fl.life * 1.4})`
            : fl.color === '#4ade80'
              ? `rgba(74, 222, 128, ${fl.life * 1.35})`
              : `rgba(253, 224, 71, ${fl.life * 1.35})`;
        ctx.fillRect(fl.lane * LANE_W + 2, 0, LANE_W - 4, BOARD_H);
      }

      for (const tile of tilesRef.current) {
        if (tile.state === 'done' || tile.state === 'missed') continue;
        const tailY = tile.headY - tile.len;
        if (tile.headY < -10 || tailY > BOARD_H + 10) continue;

        const isFading = tile.state === 'hit_fade';
        const shrink = isFading ? (1 - tile.hitFade) * 6 : 0;
        const x = tile.lane * LANE_W + 7 + shrink;
        const w = Math.max(8, LANE_W - 14 - shrink * 2);
        const cx = tile.lane * LANE_W + LANE_W * 0.5;
        const drawBottom = tile.state === 'holding' ? HIT_Y : tile.headY - shrink * 0.5;
        const drawTop = tailY + shrink * 0.5;
        const drawH = Math.max(10, drawBottom - drawTop);

        ctx.save();
        if (isFading) {
          ctx.globalAlpha = Math.max(0, tile.hitFade);
        }
        ctx.beginPath();
        ctx.roundRect(x, drawTop, w, drawH, 10);

        if (isFading) {
          ctx.shadowColor = 'rgba(254, 240, 138, 0.9)';
          ctx.shadowBlur = 16;
          ctx.fillStyle = '#fef3c7';
          ctx.fill();
          ctx.lineWidth = 2.4;
          ctx.strokeStyle = '#ffffff';
          ctx.stroke();
          ctx.restore();
          continue;
        }

        if (tile.itemKind === 'heal_one') {
          ctx.shadowColor = 'rgba(74, 222, 128, 0.85)';
          ctx.shadowBlur = 14;
          const tGrad = ctx.createLinearGradient(0, drawTop, 0, drawBottom);
          tGrad.addColorStop(0, '#064e3b');
          tGrad.addColorStop(0.55, '#15803d');
          tGrad.addColorStop(1, '#4ade80');
          ctx.fillStyle = tGrad;
          ctx.fill();
          ctx.lineWidth = 2.4;
          ctx.strokeStyle = '#dcfce7';
          ctx.stroke();
          ctx.shadowBlur = 0;

          const emY = pcMode ? drawTop + 26 : drawTop + drawH * 0.5;
          ctx.save();
          ctx.strokeStyle = 'rgba(220, 252, 231, 0.8)';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.arc(cx, emY, 17 + Math.sin(tSec * 7) * 2, 0, Math.PI * 2);
          ctx.stroke();
          ctx.fillStyle = '#f0fdf4';
          ctx.fillRect(cx - 2.5, emY - 9, 5, 18);
          ctx.fillRect(cx - 9, emY - 2.5, 18, 5);
          ctx.restore();
        } else if (tile.itemKind === 'reset_fails') {
          ctx.shadowColor = 'rgba(250, 204, 21, 0.9)';
          ctx.shadowBlur = 18;
          const tGrad = ctx.createLinearGradient(0, drawTop, 0, drawBottom);
          tGrad.addColorStop(0, '#78350f');
          tGrad.addColorStop(0.5, '#eab308');
          tGrad.addColorStop(1, '#fef08a');
          ctx.fillStyle = tGrad;
          ctx.fill();
          ctx.lineWidth = 2.6;
          ctx.strokeStyle = '#fffbeb';
          ctx.stroke();
          ctx.shadowBlur = 0;

          const stY = pcMode ? drawTop + 26 : drawTop + drawH * 0.5;
          ctx.save();
          ctx.translate(cx, stY);
          ctx.rotate(tSec * 2.2);
          ctx.strokeStyle = 'rgba(254, 249, 195, 0.85)';
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.arc(0, 0, 19, 0, Math.PI * 1.45);
          ctx.stroke();
          drawStarburst(ctx, 0, 0, 13, 5.5, 8);
          ctx.fillStyle = '#fffbeb';
          ctx.fill();
          ctx.restore();
        } else if (tile.state === 'holding') {
          const pct = Math.max(0, Math.min(1, 1 - (HIT_Y - tailY) / tile.len));
          ctx.shadowColor = 'rgba(251, 191, 36, 0.9)';
          ctx.shadowBlur = 15;
          const tGrad = ctx.createLinearGradient(0, drawTop, 0, drawBottom);
          tGrad.addColorStop(0, '#fef08a');
          tGrad.addColorStop(0.55, '#f59e0b');
          tGrad.addColorStop(1, '#ea580c');
          ctx.fillStyle = tGrad;
          ctx.fill();
          ctx.lineWidth = 2.8;
          ctx.strokeStyle = '#fffbeb';
          ctx.stroke();
          ctx.shadowBlur = 0;

          ctx.beginPath();
          ctx.arc(
            cx,
            HIT_Y,
            19 + Math.sin(nowMs * 0.022) * 3,
            -Math.PI / 2,
            -Math.PI / 2 + Math.PI * 2 * pct
          );
          ctx.strokeStyle = '#fde047';
          ctx.lineWidth = 4;
          ctx.stroke();
        } else {
          const tGrad = ctx.createLinearGradient(0, drawTop, 0, drawBottom);
          if (pcMode) {
            tGrad.addColorStop(0, '#451a03');
            tGrad.addColorStop(0.55, '#991b1b');
            tGrad.addColorStop(1, '#d97706');
          } else {
            tGrad.addColorStop(0, '#1c110a');
            tGrad.addColorStop(0.55, '#3b2414');
            tGrad.addColorStop(1, '#5a3216');
          }
          ctx.fillStyle = tGrad;
          ctx.fill();
          ctx.lineWidth = 2;
          ctx.strokeStyle = pcMode ? '#fde68a' : '#f5d5a7';
          ctx.stroke();

          if (!pcMode) {
            const sigilY = drawTop + drawH * 0.5;
            ctx.save();
            ctx.translate(cx, sigilY);
            ctx.rotate(Math.PI / 4);
            ctx.fillStyle = 'rgba(253, 224, 71, 0.25)';
            ctx.strokeStyle = '#fde68a';
            ctx.lineWidth = 1.4;
            ctx.fillRect(-10, -10, 20, 20);
            ctx.strokeRect(-10, -10, 20, 20);
            ctx.restore();
          }
        }

        if (pcMode && tile.keyLabel) {
          const badgeY =
            tile.itemKind !== 'none'
              ? drawBottom - 26
              : Math.max(drawTop + 26, Math.min(drawBottom - 26, HIT_Y - 12));
          ctx.fillStyle =
            tile.itemKind === 'heal_one'
              ? '#f0fdf4'
              : tile.itemKind === 'reset_fails'
                ? '#fffbeb'
                : '#fff8e7';
          ctx.beginPath();
          ctx.roundRect(cx - 20, badgeY - 20, 40, 40, 8);
          ctx.fill();
          ctx.lineWidth = 2;
          ctx.strokeStyle =
            tile.itemKind === 'heal_one'
              ? '#15803d'
              : tile.itemKind === 'reset_fails'
                ? '#b45309'
                : '#7a4d2c';
          ctx.stroke();

          ctx.fillStyle = '#3b2414';
          ctx.font = '700 22px "Bricolage Grotesque", "Signika", sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(tile.keyLabel, cx, badgeY + 1);
        }

        ctx.restore();
      }

      for (const sw of shockwavesRef.current) {
        const a = Math.max(0, sw.life / sw.maxLife);
        ctx.save();
        ctx.globalAlpha = a * 0.85;
        ctx.strokeStyle = sw.color;
        ctx.lineWidth = 3.2 * a + 1;
        ctx.beginPath();
        ctx.arc(sw.x, sw.y, sw.r, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      for (const s of sparksRef.current) {
        ctx.globalAlpha = Math.max(0, s.life / s.maxLife);
        ctx.fillStyle = s.color;
        ctx.beginPath();
        ctx.arc(s.x, s.y, 3.2, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      for (const ft of floatingTextsRef.current) {
        const a = Math.max(0, Math.min(1, ft.life / ft.maxLife));
        ctx.save();
        ctx.globalAlpha = a;
        ctx.font = '700 18px "Bricolage Grotesque", "Signika", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineWidth = 4;
        ctx.strokeStyle = 'rgba(12, 22, 43, 0.88)';
        ctx.strokeText(ft.text, ft.x, ft.y);
        ctx.fillStyle = ft.color;
        ctx.fillText(ft.text, ft.x, ft.y);
        ctx.restore();
      }
    };

    const tick = (nowMs: number) => {
      const dt = Math.min((nowMs - lastTs) / 1000, 0.05);
      lastTs = nowMs;

      for (const m of ambientMotes) {
        m.y -= m.vy * dt;
        if (m.y < -4) {
          m.y = BOARD_H + 4;
          m.x = (m.x + 73) % BOARD_W;
        }
      }

      hitRecoilRef.current *= Math.exp(-18 * dt);
      for (let i = 0; i < LANES; i++) {
        laneFlareRef.current[i] = Math.max(0, laneFlareRef.current[i] - dt * 3.4);
      }

      for (const fl of flashesRef.current) fl.life -= dt;
      flashesRef.current = flashesRef.current.filter((fl) => fl.life > 0);
      for (const sw of shockwavesRef.current) {
        sw.life -= dt;
        const p = 1 - Math.max(0, sw.life / sw.maxLife);
        sw.r = 12 + (sw.maxR - 12) * (1 - (1 - p) * (1 - p));
      }
      shockwavesRef.current = shockwavesRef.current.filter((sw) => sw.life > 0);
      for (const sp of sparksRef.current) {
        sp.x += sp.vx * dt;
        sp.y += sp.vy * dt;
        sp.vy += 260 * dt;
        sp.life -= dt;
      }
      sparksRef.current = sparksRef.current.filter((sp) => sp.life > 0);
      for (const ft of floatingTextsRef.current) {
        ft.y -= 36 * dt;
        ft.life -= dt;
      }
      floatingTextsRef.current = floatingTextsRef.current.filter((ft) => ft.life > 0);

      if (phaseRef.current === 'playing') {
        const ac = useGameStore.getState().sfxEnabled ? getSharedAudioContext() : null;
        const songNow =
          ac && songOriginAudioRef.current !== null
            ? ac.currentTime - songOriginAudioRef.current
            : nowMs / 1000 - songOriginPerfRef.current;

        // 45s gameplay clock starts right at the 1.8s lead-in boundary (1:40 -> 2:25)
        const nextTime = Math.max(0, DURATION - Math.max(0, songNow - TRACK_LEAD_IN_SEC));
        timeLeftRef.current = nextTime;

        if (nextTime <= 0 && failsRef.current < MAX_FAILS) {
          phaseRef.current = 'won';
          heldKeysRef.current.clear();
          activePointersRef.current.clear();
          setTimeLeft(0);
          setPhase('won');
          const winBus = mainTrackRef.current;
          if (winBus) {
            const tNow = winBus.ac.currentTime;
            const willPlayCutscene = !useGameStore.getState().zonesDone.mageCorner;
            // Full duration from win -> modal close (1.27s) + extended 4-beat lighting cutscene (~34s) = 36.0s
            const fadeDur = willPlayCutscene ? 36.0 : 3.0;
            setPianoExclusiveLock(true);
            if (!willPlayCutscene) {
              // Replay win has no done_mageCorner cutscene: cleanly stop carryover source once 3.0s fade completes
              window.setTimeout(() => {
                stopCarryoverPianoTrack(0.08);
              }, Math.round(fadeDur * 1000));
            }
            // Crossfade a soft reprise tail from 0.5s of the buffer so the music never runs dry before Beat 3 ends!
            const buf = pcmBufferRef.current;
            if (willPlayCutscene && buf && !winBus.tailSrc) {
              const tailSrc = winBus.ac.createBufferSource();
              tailSrc.buffer = buf;
              tailSrc.loop = true;
              tailSrc.loopStart = 0.5;
              tailSrc.loopEnd = 10.8;
              const tailGain = winBus.ac.createGain();
              const xStart = tNow + 2.6;
              tailGain.gain.setValueAtTime(0.0001, tNow);
              tailGain.gain.setValueAtTime(0.0001, xStart);
              tailGain.gain.linearRampToValueAtTime(0.72, xStart + 2.4);
              tailSrc.connect(tailGain);
              tailGain.connect(winBus.filter);
              tailSrc.start(xStart, 0.5);
              winBus.tailSrc = tailSrc;
            }
            winBus.filter.frequency.setValueAtTime(winBus.filter.frequency.value, tNow);
            winBus.filter.frequency.exponentialRampToValueAtTime(3200, tNow + fadeDur);
            winBus.gateGain.gain.cancelScheduledValues(tNow);
            winBus.gateGain.gain.setValueAtTime(Math.max(0.0001, winBus.gateGain.gain.value), tNow);
            // Smooth continuous fade-out all the way until the exact end of the 3-beat cutscene!
            winBus.gateGain.gain.linearRampToValueAtTime(0.0001, tNow + fadeDur);
          }
          playTreeLightSfx();
          playClimaxFanfareSfx();

          winTimeoutRef.current = window.setTimeout(() => {
            const st = useGameStore.getState();
            if (!st.zonesDone.mageCorner) {
              st.updateStoryStats({
                playfulChoiceCount: st.storyStats.playfulChoiceCount + 1,
              });
              markZoneDone('mageCorner');
              // Do NOT flip townPowerOn/treeStage yet! Let done_mageCorner cutscene show dark town -> dramatic lights-on!
              setMagicTilesOpen(false);
              window.setTimeout(() => triggerCutscene('done_mageCorner', true), 120);
            } else {
              setMagicTilesOpen(false);
            }
          }, 1150);
        } else {
          for (const tile of tilesRef.current) {
            if (tile.state === 'done' || tile.state === 'missed') continue;
            if (tile.state === 'hit_fade') {
              tile.headY = HIT_Y - (tile.hitTime - songNow) * tile.speed;
              tile.hitFade -= dt * 5.8;
              if (tile.hitFade <= 0) tile.state = 'done';
              continue;
            }
            tile.headY = HIT_Y - (tile.hitTime - songNow) * tile.speed;
            const tailY = tile.headY - tile.len;

            if (pcMode) {
              if (tile.state === 'falling' && tile.headY > HIT_Y + 46) {
                if (tile.itemKind !== 'none') {
                  tile.state = 'done';
                } else {
                  tile.state = 'missed';
                  recordFail(tile.lane, HIT_Y, 'Quá muộn!');
                }
              } else if (tile.state === 'holding') {
                const holdCompletePct = Math.max(0, Math.min(1, 1 - (HIT_Y - tailY) / tile.len));
                if (tailY >= HIT_Y - 24) {
                  tile.state = 'hit_fade';
                  tile.hitFade = 0.85;
                  lastCompleteGraceMsRef.current = nowMs;
                  const nextCombo = comboRef.current + 1;
                  comboRef.current = nextCombo;
                  setCombo(nextCombo);
                  triggerHitJuice(tile.lane, HIT_Y, '#fef08a', true);
                  spawnSparks(tile.lane * LANE_W + LANE_W * 0.5, HIT_Y, '#fde047', 24);
                  if (nextCombo > 0 && nextCombo % 3 === 0) {
                    floatingTextsRef.current.push({
                      text: nextCombo >= 9 ? 'Tuyệt vời!' : 'Chuẩn phách!',
                      x: tile.lane * LANE_W + LANE_W * 0.5,
                      y: HIT_Y - 32,
                      color: '#fef08a',
                      life: 0.65,
                      maxLife: 0.65,
                    });
                  }
                } else if (!heldKeysRef.current.has(tile.code)) {
                  // Tighter hold-release check: releasing before 84% hold counts as releasing too early!
                  if (holdCompletePct >= 0.84) {
                    tile.state = 'hit_fade';
                    tile.hitFade = 0.8;
                    lastCompleteGraceMsRef.current = nowMs;
                    const nextCombo = comboRef.current + 1;
                    comboRef.current = nextCombo;
                    setCombo(nextCombo);
                    triggerHitJuice(tile.lane, HIT_Y, '#fde047', false);
                    spawnSparks(tile.lane * LANE_W + LANE_W * 0.5, HIT_Y, '#fde047', 16);
                  } else {
                    tile.state = 'missed';
                    recordFail(tile.lane, HIT_Y, 'Thả sớm!');
                  }
                } else {
                  laneFlareRef.current[tile.lane] = Math.max(laneFlareRef.current[tile.lane], 0.85);
                  if (Math.random() < 0.45) {
                    spawnSparks(tile.lane * LANE_W + LANE_W * 0.5, HIT_Y, '#fde047', 2);
                  }
                }
              }
            } else {
              if (tile.state === 'falling' && tile.headY > HIT_Y + 56) {
                if (tile.itemKind !== 'none') {
                  tile.state = 'done';
                } else {
                  tile.state = 'missed';
                  recordFail(tile.lane, HIT_Y, 'Quá muộn!');
                }
              }
            }
          }

          if (nowMs - lastHudSyncRef.current > 80) {
            lastHudSyncRef.current = nowMs;
            setTimeLeft(nextTime);
          }
        }
      }

      draw(nowMs);
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [
    open,
    pcMode,
    ambientMotes,
    recordFail,
    triggerHitJuice,
    spawnSparks,
    markZoneDone,
    setMagicTilesOpen,
    triggerCutscene,
  ]);

  if (!open) return null;

  const progressPct = Math.max(0, Math.min(100, (timeLeft / DURATION) * 100));

  return (
    <div
      className={`ht-modal-scrim fixed inset-0 z-50 flex items-center justify-center select-none ${
        pcMode ? 'p-3' : 'p-1.5'
      }`}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div
        className={`relative flex w-fit max-w-full flex-col items-center ui-panel-parchment ${
          pcMode ? 'px-3.5 pt-4 pb-3.5' : 'px-2.5 pt-2 pb-2'
        }`}
      >
        <button
          type="button"
          onClick={closeModal}
          className="ui-btn-close absolute -top-3 -right-2 z-10"
          aria-label="Đóng trò chơi"
        >
          <span className="sr-only">×</span>
        </button>

        {/* Flat walnut status strip */}
        <div
          className={`ht-well-dark flex w-full items-center justify-between px-3 text-xs font-bold ${
            pcMode ? 'mb-1.5 py-1.5' : 'mb-1 py-1'
          }`}
        >
          <span className="flex items-center gap-1.5 font-mono tabular-nums text-[var(--ht-lantern)]">
            <img src="/ui/icons/clock.svg" alt="" draggable={false} className="h-3.5 w-3.5" />
            {timeLeft.toFixed(1)}s
          </span>

          {combo > 1 && <span className="text-[var(--ht-pine-glow)]">Chuỗi {combo}</span>}

          <div className="flex items-center gap-1" aria-label="Tinh thể hộ mệnh">
            {[0, 1, 2].map((i) => (
              <HolidaySoulGem
                key={i}
                gemIdx={i}
                intact={i < MAX_FAILS - fails}
                pulseKey={healPulse}
              />
            ))}
          </div>
        </div>

        {/* Kenney Progress Bar */}
        <div className={`w-full ui-progress-track p-0.5 ${pcMode ? 'mb-2 h-3.5' : 'mb-1 h-2.5'}`}>
          <div
            className={`h-full transition-[width] duration-75 ease-linear ${
              progressPct > 28 ? 'ui-progress-fill-green' : 'ui-progress-fill-red'
            }`}
            style={{ width: `${Math.max(4, progressPct)}%` }}
          />
        </div>

        {/* Piano board — clean single hairline frame, zero nested ornate border */}
        <div
          className="relative overflow-hidden rounded-lg border border-[var(--ht-vellum-line)] bg-[#0c162b]"
          style={{
            // Fit tightly inside viewport height while keeping aspect ratio and zero side gaps
            width: pcMode
              ? `min(calc(100vw - 64px), 440px, calc((100dvh - 156px) * ${BOARD_W / BOARD_H}))`
              : `min(calc(100vw - 44px), 680px, calc((100dvh - 112px) * ${BOARD_W / BOARD_H}))`,
          }}
        >
          <canvas
            ref={canvasRef}
            onPointerDown={handleCanvasPointerDown}
            onPointerUp={handleCanvasPointerRelease}
            onPointerCancel={handleCanvasPointerRelease}
            className="block h-auto w-full touch-none"
            style={{ aspectRatio: `${BOARD_W} / ${BOARD_H}` }}
          />

          {phase === 'ready' && (
            <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#120b07]/78 p-4 text-center">
              <div className="ht-hud-bar flex w-full flex-col items-center gap-2.5 px-4 py-3.5">
                <p className="text-sm font-bold text-[var(--ht-lantern)]">
                  {isReplay
                    ? 'Giữ đúng nhịp để chơi trọn bản nhạc'
                    : 'Giữ đúng nhịp để thắp sáng thị trấn'}
                </p>

                <p className="text-xs leading-relaxed text-[var(--ht-ink-light)]">
                  {pcMode
                    ? 'Giữ phím chữ khi ô nhạc chạm vạch vàng · Sai tối đa 3 nhịp'
                    : 'Chạm ô nhạc khi đi tới vạch vàng · Sai tối đa 3 nhịp'}
                </p>

                <div className="h-px w-full bg-[var(--ht-wood-divider)]" />

                <div className="flex w-full items-center justify-center gap-4 text-xs">
                  <span className="text-[var(--ht-pine-glow)]">
                    <strong className="font-bold">Ngọc Xanh</strong> +1 lượt
                  </span>
                  <span className="ht-hud-sep" />
                  <span className="text-[var(--ht-lantern)]">
                    <strong className="font-bold">Ngọc Vàng</strong> đầy lượt
                  </span>
                </div>

                <button
                  type="button"
                  onClick={resetAndStart}
                  className="ui-btn-red mt-1 px-6 py-1.5 text-xs sm:text-sm"
                >
                  Bắt đầu
                </button>
              </div>
            </div>
          )}

          {phase === 'failed' && (
            <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#120b07]/82 p-4 text-center">
              <div className="ht-hud-bar flex w-full flex-col items-center gap-3 px-4 py-4">
                <p className="text-xs sm:text-sm font-semibold leading-relaxed text-[var(--ht-danger)]">
                  {isReplay
                    ? 'Lệch quá 3 nhịp rồi. Hít thở rồi đánh lại bản nhạc nhé!'
                    : 'Sai quá 3 nhịp nên nguồn điện tạm ngắt. Hít thở rồi đánh lại nhé!'}
                </p>
                <div className="flex flex-wrap justify-center gap-2">
                  <button
                    type="button"
                    onClick={resetAndStart}
                    className="ui-btn-red px-5 py-1.5 text-xs"
                  >
                    Thử lại ngay
                  </button>
                  <button
                    type="button"
                    onClick={closeModal}
                    className="ui-btn-wood px-4 py-1.5 text-xs"
                  >
                    Tạm đóng
                  </button>
                </div>
              </div>
            </div>
          )}

          {phase === 'won' && (
            <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#120b07]/78 p-4 text-center">
              <div className="ht-hud-bar px-4 py-3.5 text-[var(--ht-pine-glow)]">
                <p className="text-sm font-bold leading-relaxed">
                  {isReplay
                    ? 'Hoàn thành! Bạn đánh trọn bản nhạc mượt luôn rồi đấy!'
                    : 'Hoàn thành! Nguồn điện đã nối lại khắp thị trấn rồi!'}
                </p>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

const viteHot = (import.meta as ImportMeta & { hot?: { dispose: (cb: () => void) => void } }).hot;
if (viteHot) {
  viteHot.dispose(() => {
    stopCarryoverPianoTrack(0.02);
  });
}
