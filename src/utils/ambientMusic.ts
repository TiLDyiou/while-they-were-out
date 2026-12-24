import { useEffect } from 'react';
import { useGameStore } from '../stores/useGameStore';

const TITLE_MUSIC_URL = '/audio/ambient-title-intro.mp3';
const PLAY_MUSIC_URL = '/audio/ambient-last-christmas.mp3';
const SNOW_URL = '/audio/ambient-snowfall.mp3';

// Loudness-calibrated (~ -26 dB RMS) to sit softly beneath SFX & dialogue.
const MUSIC_VOL_TITLE = 0.68;
const MUSIC_VOL_PLAY = 0.34;
const MUSIC_VOL_CUTSCENE = 0.22;

const SNOW_VOL_TITLE = 0.055;
const SNOW_VOL_PLAY = 0.05;
const SNOW_VOL_CUTSCENE = 0.03;

interface AmbientChannel {
  audio: HTMLAudioElement;
  targetVol: number;
  fadeTimer: number | null;
  resetOnStop?: boolean;
}

interface AmbientController {
  sync: () => void;
  setPianoLock: (locked: boolean, resumeDelayMs?: number) => void;
  setIntroHold: (held: boolean) => void;
  destroy: () => void;
}

type WinAmbient = Window & {
  __holidayAmbientAudio?: HTMLAudioElement;
  __holidayAmbientAudios?: HTMLAudioElement[];
  __holidayAmbientController?: AmbientController;
};

function teardownLegacyGlobals() {
  if (typeof window === 'undefined') return;
  const w = window as WinAmbient;
  if (w.__holidayAmbientController) {
    w.__holidayAmbientController.destroy();
    w.__holidayAmbientController = undefined;
  }
  if (w.__holidayAmbientAudio) {
    try {
      w.__holidayAmbientAudio.pause();
      w.__holidayAmbientAudio.volume = 0;
      w.__holidayAmbientAudio.src = '';
    } catch {
      // ignore
    }
    w.__holidayAmbientAudio = undefined;
  }
  if (w.__holidayAmbientAudios) {
    for (const a of w.__holidayAmbientAudios) {
      try {
        a.pause();
        a.volume = 0;
        a.src = '';
      } catch {
        // ignore
      }
    }
    w.__holidayAmbientAudios = undefined;
  }
}

// Immediately purge any previous controller/audio instances on module load or Vite HMR swap
teardownLegacyGlobals();

function createAmbientController(): AmbientController {
  const w = window as WinAmbient;
  let introHeld = true;
  let pianoLocked = false;
  let musicHoldUntil = 0;
  let musicHoldTimer: number | null = null;
  let unlocked = false;
  let destroyed = false;

  const createChannel = (url: string, resetOnStop = false): AmbientChannel => {
    const audio = new Audio(url);
    audio.loop = true;
    audio.preload = 'auto';
    audio.volume = 0;
    return { audio, targetVol: 0, fadeTimer: null, resetOnStop };
  };

  const titleMusicCh = createChannel(TITLE_MUSIC_URL, true);
  const playMusicCh = createChannel(PLAY_MUSIC_URL, false);
  const snowCh = createChannel(SNOW_URL, false);
  const channels = [titleMusicCh, playMusicCh, snowCh];
  w.__holidayAmbientAudios = channels.map((c) => c.audio);

  const stopFade = (ch: AmbientChannel) => {
    if (ch.fadeTimer !== null) {
      window.clearInterval(ch.fadeTimer);
      ch.fadeTimer = null;
    }
  };

  const hardMuteChannel = (ch: AmbientChannel) => {
    stopFade(ch);
    ch.targetVol = 0;
    try {
      ch.audio.volume = 0;
      if (!ch.audio.paused) {
        ch.audio.pause();
      }
      if (ch.resetOnStop) {
        ch.audio.currentTime = 0;
      }
    } catch {
      // ignore
    }
  };

  const fadeChannel = (ch: AmbientChannel, nextTarget: number, durationMs: number) => {
    ch.targetVol = nextTarget;
    stopFade(ch);
    const startVol = ch.audio.volume;
    const startAt = performance.now();
    const dur = Math.max(60, durationMs);

    ch.fadeTimer = window.setInterval(() => {
      if (destroyed) {
        stopFade(ch);
        return;
      }
      const u = Math.min(1, (performance.now() - startAt) / dur);
      const eased = u * (2 - u);
      ch.audio.volume = Math.max(0, Math.min(1, startVol + (ch.targetVol - startVol) * eased));
      if (u >= 1) {
        stopFade(ch);
        if (ch.targetVol <= 0.001) {
          ch.audio.volume = 0;
          ch.audio.pause();
          if (ch.resetOnStop) {
            try {
              ch.audio.currentTime = 0;
            } catch {
              // ignore
            }
          }
        }
      }
    }, 30);
  };

  const isMusicHardBlocked = () => {
    const s = useGameStore.getState();
    return (
      !s.sfxEnabled ||
      (typeof document !== 'undefined' && document.hidden) ||
      introHeld ||
      pianoLocked ||
      s.magicTilesOpen ||
      s.activeCutscene === 'done_mageCorner' ||
      performance.now() < musicHoldUntil
    );
  };

  const getTargetVolumes = (): {
    titleMusic: number;
    playMusic: number;
    snow: number;
    instantMuteMusic: boolean;
  } => {
    const s = useGameStore.getState();
    if (!s.sfxEnabled || (typeof document !== 'undefined' && document.hidden) || introHeld) {
      return { titleMusic: 0, playMusic: 0, snow: 0, instantMuteMusic: true };
    }
    if (pianoLocked || s.magicTilesOpen) {
      return { titleMusic: 0, playMusic: 0, snow: 0, instantMuteMusic: true };
    }
    if (s.gameMode === 'title' || s.cardOpen) {
      return {
        titleMusic: MUSIC_VOL_TITLE,
        playMusic: 0,
        snow: SNOW_VOL_TITLE,
        instantMuteMusic: false,
      };
    }
    const snowVol = s.activeCutscene !== null ? SNOW_VOL_CUTSCENE : SNOW_VOL_PLAY;
    if (s.activeCutscene === 'done_mageCorner' || performance.now() < musicHoldUntil) {
      return { titleMusic: 0, playMusic: 0, snow: snowVol, instantMuteMusic: true };
    }
    if (s.activeCutscene !== null) {
      return {
        titleMusic: 0,
        playMusic: MUSIC_VOL_CUTSCENE,
        snow: SNOW_VOL_CUTSCENE,
        instantMuteMusic: false,
      };
    }
    return {
      titleMusic: 0,
      playMusic: MUSIC_VOL_PLAY,
      snow: SNOW_VOL_PLAY,
      instantMuteMusic: false,
    };
  };

  const syncChannel = (
    ch: AmbientChannel,
    next: number,
    instantMute: boolean,
    fadeOutMs: number,
    isMusic: boolean,
    getLatest: () => number
  ) => {
    if (destroyed) return;
    if (next <= 0.001) {
      if (instantMute) {
        hardMuteChannel(ch);
      } else if (!ch.audio.paused || ch.audio.volume > 0.001) {
        if (ch.targetVol > 0.001 || ch.fadeTimer === null) {
          fadeChannel(ch, 0, fadeOutMs);
        }
      }
      return;
    }

    if (ch.audio.paused) {
      ch.audio.volume = 0;
      const p = ch.audio.play();
      if (p && typeof p.then === 'function') {
        p.then(() => {
          if (destroyed) return;
          unlocked = true;
          const latest = getLatest();
          if (latest > 0.001 && !(isMusic && isMusicHardBlocked())) {
            fadeChannel(ch, latest, 1400);
          } else {
            hardMuteChannel(ch);
          }
        }).catch(() => {
          // Browser blocked autoplay until first user gesture
        });
      } else {
        unlocked = true;
        fadeChannel(ch, next, 1400);
      }
    } else if (Math.abs(next - ch.targetVol) > 0.005) {
      fadeChannel(ch, next, 650);
    }
  };

  const sync = () => {
    if (destroyed) return;
    const vols = getTargetVolumes();
    syncChannel(
      titleMusicCh,
      vols.titleMusic,
      vols.instantMuteMusic,
      950,
      true,
      () => getTargetVolumes().titleMusic
    );
    syncChannel(
      playMusicCh,
      vols.playMusic,
      vols.instantMuteMusic,
      950,
      true,
      () => getTargetVolumes().playMusic
    );
    syncChannel(
      snowCh,
      vols.snow,
      vols.instantMuteMusic,
      320,
      false,
      () => getTargetVolumes().snow
    );
  };

  const setPianoLock = (locked: boolean, resumeDelayMs = 260) => {
    if (destroyed) return;
    if (locked) {
      pianoLocked = true;
      if (musicHoldTimer !== null) {
        window.clearTimeout(musicHoldTimer);
        musicHoldTimer = null;
      }
      // Zero-latency mute & pause so ambient music never overlaps a single frame of Magic Piano
      hardMuteChannel(titleMusicCh);
      hardMuteChannel(playMusicCh);
      hardMuteChannel(snowCh);
      return;
    }

    pianoLocked = false;
    const target = performance.now() + Math.max(0, resumeDelayMs);
    if (target > musicHoldUntil) {
      musicHoldUntil = target;
    }
    if (musicHoldTimer !== null) {
      window.clearTimeout(musicHoldTimer);
    }
    const wait = Math.max(0, Math.ceil(musicHoldUntil - performance.now())) + 25;
    musicHoldTimer = window.setTimeout(() => {
      musicHoldTimer = null;
      sync();
    }, wait);
    sync();
  };

  const onFirstGesture = () => {
    if (!unlocked) sync();
  };

  const onVisibility = () => sync();

  const unsub = useGameStore.subscribe((state, prev) => {
    if (
      state.sfxEnabled !== prev.sfxEnabled ||
      state.gameMode !== prev.gameMode ||
      state.cardOpen !== prev.cardOpen ||
      state.magicTilesOpen !== prev.magicTilesOpen ||
      state.activeCutscene !== prev.activeCutscene
    ) {
      sync();
    }
  });

  // Capture-phase listeners ensure stopPropagation() on UI overlays never blocks first-gesture unlock
  window.addEventListener('pointerdown', onFirstGesture, { capture: true, passive: true });
  window.addEventListener('touchstart', onFirstGesture, { capture: true, passive: true });
  window.addEventListener('keydown', onFirstGesture, { capture: true, passive: true });
  document.addEventListener('visibilitychange', onVisibility);
  sync();

  const destroy = () => {
    if (destroyed) return;
    destroyed = true;
    unsub();
    if (musicHoldTimer !== null) {
      window.clearTimeout(musicHoldTimer);
      musicHoldTimer = null;
    }
    window.removeEventListener('pointerdown', onFirstGesture, true);
    window.removeEventListener('touchstart', onFirstGesture, true);
    window.removeEventListener('keydown', onFirstGesture, true);
    document.removeEventListener('visibilitychange', onVisibility);
    for (const ch of channels) {
      stopFade(ch);
      try {
        ch.audio.pause();
        ch.audio.volume = 0;
        ch.audio.src = '';
      } catch {
        // ignore
      }
    }
    if (w.__holidayAmbientAudios?.[0] === titleMusicCh.audio) {
      w.__holidayAmbientAudios = undefined;
    }
  };

  const setIntroHold = (held: boolean) => {
    if (destroyed) return;
    introHeld = held;
    sync();
  };

  return { sync, setPianoLock, setIntroHold, destroy };
}

function getOrCreateController(): AmbientController | null {
  if (typeof window === 'undefined') return null;
  const w = window as WinAmbient;
  if (!w.__holidayAmbientController) {
    w.__holidayAmbientController = createAmbientController();
  }
  return w.__holidayAmbientController;
}

/**
 * Hard-locks ambient BGM off the instant Magic Piano opens or plays, and only releases
 * after Magic Piano's Web Audio sources have completely stopped and disconnected.
 */
export function setPianoExclusiveLock(locked: boolean, resumeDelayMs = 260) {
  getOrCreateController()?.setPianoLock(locked, resumeDelayMs);
}

export function setIntroGateHold(held: boolean) {
  getOrCreateController()?.setIntroHold(held);
}

export function useAmbientMusic() {
  useEffect(() => {
    const ctrl = getOrCreateController();
    ctrl?.sync();
  }, []);
}

const viteHot = (import.meta as ImportMeta & { hot?: { dispose: (cb: () => void) => void } }).hot;
if (viteHot) {
  viteHot.dispose(() => {
    teardownLegacyGlobals();
  });
}
