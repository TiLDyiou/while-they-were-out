import { useEffect, useRef, useState } from 'react';
import {
  actionTriggerRef,
  inputRef,
  playerPosRef,
  snowballChargeRef,
  useGameStore,
} from '../../stores/useGameStore';

const MAX_RADIUS = 44;

export function MobileJoystick() {
  const gameMode = useGameStore((s) => s.gameMode);
  const activeCutscene = useGameStore((s) => s.activeCutscene);
  const missionGuide = useGameStore((s) => s.missionGuide);
  const freezeActive = useGameStore((s) => s.freezeActive);
  const hasEntered = useGameStore((s) => s.hasEntered);
  const mainCardOpen = useGameStore((s) => s.mainCardOpen);
  const authorChatOpen = useGameStore((s) => s.authorChatOpen);
  const magicTilesOpen = useGameStore((s) => s.magicTilesOpen);
  const cardOpen = useGameStore((s) => s.cardOpen);
  const sandboxFreezeActive = useGameStore((s) => s.sandboxFreezeActive);
  const isMobile = useGameStore((s) => s.isMobile);
  const quality = useGameStore((s) => s.quality);
  const nearbyPrompt = useGameStore((s) => s.nearbyPrompt);
  const bossHudActive = useGameStore((s) => Boolean(s.bossHud?.active));
  const ridingSleigh = useGameStore((s) => s.ridingSleigh);
  const visible =
    (isMobile || quality === 'low') &&
    gameMode !== 'title' &&
    activeCutscene === null &&
    missionGuide === null &&
    !freezeActive &&
    !sandboxFreezeActive &&
    hasEntered &&
    !mainCardOpen &&
    !authorChatOpen &&
    !magicTilesOpen &&
    !cardOpen;

  const padRef = useRef<HTMLDivElement | null>(null);
  const pointerIdRef = useRef<number | null>(null);
  const throwPointerIdRef = useRef<number | null>(null);
  const ascendPointerIdRef = useRef<number | null>(null);
  const descendPointerIdRef = useRef<number | null>(null);
  const originRef = useRef({ x: 0, y: 0 });
  const [knob, setKnob] = useState({ x: 0, y: 0, active: false });
  const [flightHold, setFlightHold] = useState({ up: false, down: false });

  useEffect(() => {
    if (!visible || !ridingSleigh) {
      if (ascendPointerIdRef.current !== null) {
        ascendPointerIdRef.current = null;
        inputRef.jump = false;
      }
      if (descendPointerIdRef.current !== null) {
        descendPointerIdRef.current = null;
        inputRef.sprint = false;
      }
      setFlightHold((cur) => (cur.up || cur.down ? { up: false, down: false } : cur));
    }
    return () => {
      if (ascendPointerIdRef.current !== null) {
        ascendPointerIdRef.current = null;
        inputRef.jump = false;
      }
      if (descendPointerIdRef.current !== null) {
        descendPointerIdRef.current = null;
        inputRef.sprint = false;
      }
    };
  }, [visible, ridingSleigh]);

  if (!visible) return null;

  const updateFromClient = (clientX: number, clientY: number) => {
    const dx = clientX - originRef.current.x;
    const dy = clientY - originRef.current.y;
    const dist = Math.hypot(dx, dy);
    const clamped = Math.min(dist, MAX_RADIUS);
    const angle = Math.atan2(dy, dx);
    const kx = dist > 0 ? Math.cos(angle) * clamped : 0;
    const ky = dist > 0 ? Math.sin(angle) * clamped : 0;

    setKnob({ x: kx, y: ky, active: true });
    inputRef.moveX = kx / MAX_RADIUS;
    inputRef.moveZ = -ky / MAX_RADIUS;
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (pointerIdRef.current !== null) return;
    e.stopPropagation();
    const rect = padRef.current?.getBoundingClientRect();
    if (!rect) return;
    originRef.current = {
      x: rect.left + rect.width / 2,
      y: rect.top + rect.height / 2,
    };
    pointerIdRef.current = e.pointerId;
    e.currentTarget.setPointerCapture(e.pointerId);
    updateFromClient(e.clientX, e.clientY);
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (pointerIdRef.current !== e.pointerId) return;
    e.stopPropagation();
    updateFromClient(e.clientX, e.clientY);
  };

  const onPointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    if (pointerIdRef.current !== e.pointerId) return;
    e.stopPropagation();
    pointerIdRef.current = null;
    setKnob({ x: 0, y: 0, active: false });
    inputRef.moveX = 0;
    inputRef.moveZ = 0;
  };

  const stopProp = (e: React.PointerEvent) => e.stopPropagation();

  const onThrowDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (throwPointerIdRef.current !== null) return;
    e.stopPropagation();
    throwPointerIdRef.current = e.pointerId;
    e.currentTarget.setPointerCapture(e.pointerId);
    snowballChargeRef.charging = true;
    snowballChargeRef.startedAt = performance.now();
    snowballChargeRef.power = 0;
  };

  const onThrowEnd = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (throwPointerIdRef.current !== e.pointerId) return;
    e.stopPropagation();
    throwPointerIdRef.current = null;
    if (snowballChargeRef.charging) {
      const effectiveStart = Math.max(
        snowballChargeRef.startedAt,
        playerPosRef.throwCooldownUntil
      );
      const elapsed = performance.now() - effectiveStart;
      snowballChargeRef.charging = false;
      snowballChargeRef.power = 0;
      if (elapsed >= -25) {
        snowballChargeRef.releasePower = Math.min(1, Math.max(0, elapsed) / 920);
        actionTriggerRef.throwSnowballCount += 1;
      }
    }
  };

  const onAscendDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (ascendPointerIdRef.current !== null) return;
    e.stopPropagation();
    ascendPointerIdRef.current = e.pointerId;
    e.currentTarget.setPointerCapture(e.pointerId);
    inputRef.jump = true;
    setFlightHold((cur) => ({ ...cur, up: true }));
  };

  const onAscendEnd = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (ascendPointerIdRef.current !== e.pointerId) return;
    e.stopPropagation();
    ascendPointerIdRef.current = null;
    inputRef.jump = false;
    setFlightHold((cur) => ({ ...cur, up: false }));
  };

  const onDescendDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (descendPointerIdRef.current !== null) return;
    e.stopPropagation();
    descendPointerIdRef.current = e.pointerId;
    e.currentTarget.setPointerCapture(e.pointerId);
    inputRef.sprint = true;
    setFlightHold((cur) => ({ ...cur, down: true }));
  };

  const onDescendEnd = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (descendPointerIdRef.current !== e.pointerId) return;
    e.stopPropagation();
    descendPointerIdRef.current = null;
    inputRef.sprint = false;
    setFlightHold((cur) => ({ ...cur, down: false }));
  };

  return (
    <>
      {/* Left Virtual Joystick (Kenney wood medallion) */}
      <div
        className="fixed bottom-12 left-5 z-20 flex items-center justify-center touch-none select-none"
        style={{ touchAction: 'none' }}
      >
        <div
          ref={padRef}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerEnd}
          onPointerCancel={onPointerEnd}
          className="relative flex h-28 w-28 items-center justify-center bg-[url('/ui/adventure/round_brown.png')] bg-contain bg-center bg-no-repeat drop-shadow-lg opacity-90"
          style={{ touchAction: 'none' }}
          aria-label="Joystick di chuyển"
        >
          <div
            className={`h-12 w-12 bg-[url('/ui/adventure/round_brown_dark.png')] bg-contain bg-center bg-no-repeat transition-transform ${
              knob.active ? 'brightness-115 scale-105' : ''
            }`}
            style={{
              transform: `translate3d(${knob.x}px, ${knob.y}px, 0)`,
            }}
          />
        </div>
      </div>

      {/* Right Ergonomic Action Buttons (Kenney wood medallions) */}
      <div
        className="fixed bottom-12 right-5 z-20 flex flex-col items-end gap-2.5 touch-none select-none"
        style={{ touchAction: 'none' }}
        onPointerDown={stopProp}
      >
        {ridingSleigh ? (
          <>
            <button
              type="button"
              onPointerDown={onAscendDown}
              onPointerUp={onAscendEnd}
              onPointerCancel={onAscendEnd}
              onLostPointerCapture={onAscendEnd}
              className={`flex h-14 w-14 flex-col items-center justify-center bg-[url('/ui/adventure/round_brown_dark.png')] bg-contain bg-center bg-no-repeat drop-shadow-lg transition cursor-pointer ${
                flightHold.up ? 'scale-95 brightness-125' : ''
              }`}
              aria-label="Giữ để bay lên"
            >
              <span className="text-sm leading-none font-bold text-[var(--ht-lantern)]">▲</span>
              <span className="mt-0.5 text-[10px] leading-none font-bold text-[var(--ht-ink-light)]">
                Lên
              </span>
            </button>
            <button
              type="button"
              onPointerDown={onDescendDown}
              onPointerUp={onDescendEnd}
              onPointerCancel={onDescendEnd}
              onLostPointerCapture={onDescendEnd}
              className={`flex h-14 w-14 flex-col items-center justify-center bg-[url('/ui/adventure/round_brown_dark.png')] bg-contain bg-center bg-no-repeat drop-shadow-lg transition cursor-pointer ${
                flightHold.down ? 'scale-95 brightness-125' : ''
              }`}
              aria-label="Giữ để hạ xuống"
            >
              <span className="text-[10px] leading-none font-bold text-[var(--ht-ink-light)]">
                Xuống
              </span>
              <span className="mt-0.5 text-sm leading-none font-bold text-[var(--ht-lantern)]">▼</span>
            </button>
          </>
        ) : (
          <>
            {nearbyPrompt?.secondaryLabel && (
              <button
                type="button"
                onClick={() => {
                  actionTriggerRef.recruitCount += 1;
                }}
                className="flex h-12 w-12 items-center justify-center bg-[url('/ui/adventure/round_brown_dark.png')] bg-contain bg-center bg-no-repeat text-lg drop-shadow-lg active:scale-95 cursor-pointer"
                aria-label="Rủ thú cưng đi cùng"
              >
                <span className="text-[11px] font-bold text-[var(--ht-ink-light)]">Rủ</span>
              </button>
            )}
            <div className="flex items-center gap-2.5">
              {bossHudActive && (
                <button
                  type="button"
                  onPointerDown={onThrowDown}
                  onPointerUp={onThrowEnd}
                  onPointerCancel={onThrowEnd}
                  className="flex h-13 w-13 items-center justify-center bg-[url('/ui/adventure/round_brown_dark.png')] bg-contain bg-center bg-no-repeat drop-shadow-lg active:scale-95 cursor-pointer"
                  aria-label="Nhấn hoặc giữ để ném bóng tuyết"
                >
                  <span className="text-[11px] font-bold text-[var(--ht-ink-light)]">Ném</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  actionTriggerRef.interactCount += 1;
                }}
                className={`flex h-15 w-15 items-center justify-center bg-[url('/ui/adventure/round_brown_dark.png')] bg-contain bg-center bg-no-repeat drop-shadow-lg transition active:scale-95 cursor-pointer ${
                  nearbyPrompt ? 'brightness-125 drop-shadow-[0_0_12px_rgba(251,191,36,0.75)]' : 'opacity-85'
                }`}
                aria-label="Tương tác"
              >
                <span className="text-xs font-bold text-[var(--ht-lantern)]">Dùng</span>
              </button>
            </div>
          </>
        )}
      </div>
    </>
  );
}
