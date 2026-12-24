import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useGLTF, useProgress } from '@react-three/drei';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import {
  detectIsMobile,
  GRAPHICS_PRESETS,
  isMobilePortraitViewport,
  isTouchMobileDevice,
} from './config/graphics';
import { MODEL_URLS, PET_INFO, PET_SPECIES_LIST } from './config/world';
import { useGameStore } from './stores/useGameStore';
import { AuthorChatModal } from './components/ui/AuthorChatModal';
import { BossHud } from './components/ui/BossHud';
import { CutsceneOverlay } from './components/ui/CutsceneOverlay';
import { GreetingToast } from './components/ui/GreetingToast';
import { Hud } from './components/ui/Hud';
import { MagicTilesModal } from './components/ui/MagicTilesModal';
import { MainCardModal } from './components/ui/MainCardModal';
import { MissionGuideModal } from './components/ui/MissionGuideModal';
import { MobileJoystick } from './components/ui/MobileJoystick';
import { Night24CardModal } from './components/ui/Night24CardModal';
import { RailBuilderHud } from './components/ui/RailBuilderHud';
import { TitleOverlay } from './components/ui/TitleOverlay';
import { Scene } from './components/world/Scene';
import { setIntroGateHold, useAmbientMusic } from './utils/ambientMusic';
import { playBellSfx } from './utils/soundEffects';

// Start preloading core models immediately during the loading screen instead of after boot!
const PRELOAD_URLS: readonly string[] = [
  MODEL_URLS.player,
  MODEL_URLS.authorNpc,
  MODEL_URLS.npcSoldier,
  MODEL_URLS.npcMaleB,
  MODEL_URLS.npcMage,
  MODEL_URLS.npcRanger,
  MODEL_URLS.npcRogueRedPink,
  ...PET_SPECIES_LIST.map((sp) => PET_INFO[sp].url),
];

function LoadingAndHeadphoneGate({
  progress,
  warming,
  ready,
  fading,
  isMobile,
  onEnter,
}: {
  progress: number;
  warming: boolean;
  ready: boolean;
  fading: boolean;
  isMobile: boolean;
  onEnter: () => void;
}) {
  const pct = Math.min(100, Math.max(4, Math.round(progress)));
  return (
    <div
      onClick={ready && !fading ? onEnter : undefined}
      className={`fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#120b07] px-6 text-center text-[var(--ht-ink-light)] transition-opacity duration-500 select-none ${
        fading ? 'pointer-events-none opacity-0' : 'opacity-100'
      } ${ready ? 'cursor-pointer' : ''}`}
    >
      {!ready ? (
        <div className="flex flex-col items-center gap-3.5">
          <div className="h-9 w-9 animate-spin rounded-full border-2 border-[var(--ht-wood-line)] border-t-[var(--ht-lantern)]" />
          <p className="font-display text-base font-bold tracking-wide text-[var(--ht-ink-light)]">
            {warming ? 'Đang khởi động thị trấn...' : 'Đang dựng thị trấn Giáng Sinh...'}
          </p>
          <div className="h-2 w-52 overflow-hidden rounded-full bg-[#261810] ring-1 ring-[var(--ht-wood-line)]">
            <div
              className="h-full bg-[var(--ht-lantern)] transition-[width] duration-200 ease-out"
              style={{ width: `${warming ? 100 : pct}%` }}
            />
          </div>
        </div>
      ) : (
        <div className="flex max-w-sm flex-col items-center gap-3.5">
          <div className="flex h-16 w-16 items-center justify-center rounded-full border border-[var(--ht-wood-line-strong)] bg-[#261810]/90 shadow-lg">
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="var(--ht-lantern)"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="h-8 w-8"
              aria-hidden="true"
            >
              <path d="M4 13a8 8 0 0 1 16 0" />
              <rect x="3" y="13" width="4" height="7" rx="1.5" />
              <rect x="17" y="13" width="4" height="7" rx="1.5" />
            </svg>
          </div>
          <h1 className="font-display text-lg sm:text-xl font-bold tracking-wide text-[var(--ht-ink-light)]">
            Khuyến nghị đeo tai nghe
          </h1>
          <p className="text-xs sm:text-sm leading-relaxed text-[var(--ht-ink-muted-light)]">
            Thị trấn có nhạc Giáng Sinh, có tiếng tuyết rơi lẫn tiếng còi tàu. Đeo tai nghe vào cho đỡ phí công tác giả ngồi chỉnh âm thanh nha
          </p>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onEnter();
            }}
            className="ui-btn-red mt-1.5 px-8 py-2 text-sm tracking-wide shadow-xl"
          >
            Tiếp tục
          </button>
          <span className="text-[11px] text-[var(--ht-ink-muted-light)]/75">
            {isMobile ? 'Chạm vào màn hình để tiếp tục' : 'Nhấn Space hoặc click chuột để tiếp tục'}
          </span>
        </div>
      )}
    </div>
  );
}

function MobileLandscapePrompt() {
  return (
    <div
      className="fixed inset-0 z-60 flex flex-col items-center justify-center gap-4 bg-[#120b07]/96 px-6 text-center text-[var(--ht-ink-light)] backdrop-blur-md select-none"
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="flex h-16 w-16 items-center justify-center rounded-full border border-[var(--ht-wood-line-strong)] bg-[#261810]/90 shadow-lg">
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="var(--ht-lantern)"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="ht-phone-rotate-anim h-8 w-8"
          aria-hidden="true"
        >
          <rect x="7" y="2.5" width="10" height="19" rx="2.2" />
          <line x1="11" y1="18.5" x2="13" y2="18.5" />
        </svg>
      </div>
      <h2 className="font-display text-lg font-bold tracking-wide text-[var(--ht-ink-light)]">
        Xoay ngang màn hình
      </h2>
      <p className="max-w-xs text-xs sm:text-sm leading-relaxed text-[var(--ht-ink-muted-light)]">
        Vui lòng xoay ngang điện thoại để có góc nhìn rộng và điều khiển thuận tay hơn.
      </p>
    </div>
  );
}

/**
 * Waits until all Three.js assets finish loading, pre-compiles WebGL shaders via gl.compile(),
 * and lets ~18 frames + Rapier physics settle smoothly BEFORE dismissing the loading screen.
 */
function BootWarmupGate({
  onWarming,
  onReady,
}: {
  onWarming: () => void;
  onReady: () => void;
}) {
  const { gl, scene, camera } = useThree();
  const { active, loaded, total } = useProgress();
  const stateRef = useRef({
    everLoaded: false,
    idleSince: 0,
    compiled: false,
    warmFrames: 0,
    done: false,
  });

  useEffect(() => {
    if (loaded > 0 || total > 0) {
      stateRef.current.everLoaded = true;
    }
  }, [loaded, total]);

  // Safety fallback so loading screen can never get permanently stuck
  useEffect(() => {
    const id = window.setTimeout(() => {
      if (!stateRef.current.done) {
        stateRef.current.done = true;
        onReady();
      }
    }, 12000);
    return () => window.clearTimeout(id);
  }, [onReady]);

  useFrame(() => {
    const st = stateRef.current;
    if (st.done) return;

    const now = performance.now();
    if (active) {
      st.idleSince = 0;
      st.warmFrames = 0;
      return;
    }

    if (!st.everLoaded && now < 800) return;

    if (st.idleSince === 0) {
      st.idleSince = now;
      return;
    }

    // Wait 350ms of quiet after last Suspense asset resolves to ensure nested Suspense mounts kicked off
    if (now - st.idleSince < 350) return;

    if (!st.compiled) {
      st.compiled = true;
      onWarming();
      try {
        gl.compile(scene, camera);
      } catch {
        // ignore shader compile edge cases
      }
      return;
    }

    // Let 20 real frames render behind the loading curtain so GPU textures, shadows, bloom & Rapier settle at full FPS
    st.warmFrames += 1;
    if (st.warmFrames >= 20 && now - st.idleSince >= 950) {
      st.done = true;
      onReady();
    }
  });

  return null;
}

export default function App() {
  useAmbientMusic();
  const quality = useGameStore((s) => s.quality);
  const isMobile = useGameStore((s) => s.isMobile);
  const preset = GRAPHICS_PRESETS[quality];
  const { progress } = useProgress();
  const [warming, setWarming] = useState(false);
  const [bootReady, setBootReady] = useState(false);
  const [introEntered, setIntroEntered] = useState(false);
  const [overlayGone, setOverlayGone] = useState(false);
  const [mobilePortrait, setMobilePortrait] = useState(() => isMobilePortraitViewport());

  useEffect(() => {
    setIntroGateHold(true);
    return () => {
      setIntroGateHold(false);
    };
  }, []);

  useEffect(() => {
    const syncViewport = () => {
      setMobilePortrait(isMobilePortraitViewport());
      const nextMobile = detectIsMobile();
      if (useGameStore.getState().isMobile !== nextMobile) {
        useGameStore.setState({ isMobile: nextMobile });
      }
    };
    syncViewport();
    window.addEventListener('resize', syncViewport);
    window.addEventListener('orientationchange', syncViewport);
    window.visualViewport?.addEventListener('resize', syncViewport);
    return () => {
      window.removeEventListener('resize', syncViewport);
      window.removeEventListener('orientationchange', syncViewport);
      window.visualViewport?.removeEventListener('resize', syncViewport);
    };
  }, []);

  const handleEnterFromHeadphoneGate = useCallback(() => {
    if (introEntered) return;
    setIntroEntered(true);
    setIntroGateHold(false);
    playBellSfx();
    // Must run inside the tap gesture: browsers reject fullscreen without one
    if (!isTouchMobileDevice() || document.fullscreenElement) return;
    const root = document.documentElement as HTMLElement & {
      webkitRequestFullscreen?: () => Promise<void> | void;
    };
    const lockLandscape = () => {
      const orient = screen.orientation as ScreenOrientation & {
        lock?: (mode: string) => Promise<void>;
      };
      orient?.lock?.('landscape')?.catch?.(() => {});
    };
    try {
      const req = root.requestFullscreen
        ? root.requestFullscreen({ navigationUI: 'hide' })
        : root.webkitRequestFullscreen?.();
      Promise.resolve(req).then(lockLandscape).catch(() => {});
    } catch {
      // iPhone Safari has no element fullscreen API: stay in the normal viewport
    }
  }, [introEntered]);

  useEffect(() => {
    if (!bootReady || introEntered || mobilePortrait) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Space' || e.code === 'Enter') {
        e.preventDefault();
        handleEnterFromHeadphoneGate();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [bootReady, introEntered, mobilePortrait, handleEnterFromHeadphoneGate]);

  // Kick off GLB preloads right away while the LoadingOverlay is visible
  useEffect(() => {
    for (const u of PRELOAD_URLS) {
      try {
        useGLTF.preload(u);
      } catch {
        // ignore
      }
    }
  }, []);

  useEffect(() => {
    if (!introEntered) return;
    const id = window.setTimeout(() => setOverlayGone(true), 520);
    return () => window.clearTimeout(id);
  }, [introEntered]);

  return (
    <div className="game-canvas-wrap relative h-full w-full overflow-hidden">
      <Canvas
        dpr={preset.dpr}
        shadows={preset.shadows}
        camera={{ fov: 50, near: 0.2, far: 160, position: [-21, 16.5, 28] }}
        gl={{
          antialias: quality === 'high',
          powerPreference: 'high-performance',
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: 1.08,
        }}
        style={{ touchAction: 'none', userSelect: 'none' }}
        onContextMenu={(e) => e.preventDefault()}
      >
        <Suspense fallback={null}>
          <Scene />
          <BootWarmupGate
            onWarming={() => setWarming(true)}
            onReady={() => setBootReady(true)}
          />
        </Suspense>
      </Canvas>

      {!overlayGone && (
        <LoadingAndHeadphoneGate
          progress={progress}
          warming={warming}
          ready={bootReady}
          fading={introEntered}
          isMobile={isMobile}
          onEnter={handleEnterFromHeadphoneGate}
        />
      )}

      {mobilePortrait && <MobileLandscapePrompt />}

      <TitleOverlay />
      <CutsceneOverlay />
      <MissionGuideModal />
      <MagicTilesModal />
      <Night24CardModal />
      <GreetingToast />
      <MainCardModal />
      <AuthorChatModal />
      <BossHud />
      <RailBuilderHud />
      <Hud />
      <MobileJoystick />
    </div>
  );
}
