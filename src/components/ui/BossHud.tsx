import { useEffect, useRef, useState } from 'react';
import { playerPosRef, snowballChargeRef, useGameStore } from '../../stores/useGameStore';

export function BossHud() {
  const bossHud = useGameStore((s) => s.bossHud);
  const gameMode = useGameStore((s) => s.gameMode);
  const activeCutscene = useGameStore((s) => s.activeCutscene);
  const missionGuide = useGameStore((s) => s.missionGuide);
  const [flashActive, setFlashActive] = useState(false);
  const [captionVisible, setCaptionVisible] = useState(false);

  const chargeWrapRef = useRef<HTMLDivElement | null>(null);
  const chargeFillRef = useRef<HTMLDivElement | null>(null);
  const chargeLabelRef = useRef<HTMLSpanElement | null>(null);
  const captionWrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!bossHud || bossHud.hitFlashAt <= 0) return;
    setFlashActive(true);
    const id = window.setTimeout(() => setFlashActive(false), 360);
    return () => window.clearTimeout(id);
  }, [bossHud?.hitFlashAt]);

  useEffect(() => {
    if (!bossHud?.active || !bossHud.statusText) {
      setCaptionVisible(false);
      return;
    }
    setCaptionVisible(true);
    const id = window.setTimeout(() => setCaptionVisible(false), 3200);
    return () => window.clearTimeout(id);
  }, [bossHud?.active, bossHud?.statusText]);

  const visible =
    gameMode === 'play' && !activeCutscene && !missionGuide && Boolean(bossHud?.active);

  // Drive Giant Snowball charge bar at native 60/120fps directly from snowballChargeRef (zero React stutter!)
  useEffect(() => {
    if (!visible) return;
    let raf = 0;
    let wasShowing = false;
    let lastPwr = -1;
    let wasReady = false;

    const tick = () => {
      const wrap = chargeWrapRef.current;
      const fill = chargeFillRef.current;
      const lbl = chargeLabelRef.current;
      const cap = captionWrapRef.current;
      const now = performance.now();
      const active =
        snowballChargeRef.charging &&
        snowballChargeRef.canChargeGiant &&
        now >= playerPosRef.throwCooldownUntil &&
        (!snowballChargeRef.limitedAmmo || snowballChargeRef.ammo > 0);
      const pwr = active ? Math.max(0, Math.min(1, snowballChargeRef.power)) : 0;
      const show = pwr > 0.02;

      if (wrap && show !== wasShowing) {
        wasShowing = show;
        wrap.style.display = show ? 'flex' : 'none';
        if (cap) cap.style.opacity = show ? '0' : '1';
      }
      if (show && fill && lbl && Math.abs(pwr - lastPwr) > 0.001) {
        lastPwr = pwr;
        const ready = pwr >= 0.55;
        fill.style.transform = `scaleX(${pwr.toFixed(4)})`;
        if (ready !== wasReady) {
          wasReady = ready;
          fill.style.background = ready ? 'var(--ht-frost)' : 'var(--ht-lantern)';
          lbl.style.color = ready ? 'var(--ht-frost)' : 'var(--ht-lantern)';
        }
        lbl.textContent = ready ? 'Cầu lớn!' : `${Math.round(pwr * 100)}%`;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [visible]);

  if (!visible || !bossHud) return null;

  return (
    <>
      {flashActive && (
        <div
          className="pointer-events-none fixed inset-0 z-35 transition-opacity duration-300"
          style={{
            boxShadow: 'inset 0 0 90px 26px rgba(125, 211, 252, 0.7)',
          }}
        />
      )}

      {/* Single flat carved-walnut objective strip at top-center */}
      <div className="pointer-events-none fixed inset-x-0 top-3 z-36 flex flex-col items-center gap-1.5 px-3 select-none">
        <div className="ht-hud-bar flex items-center gap-2.5 px-3 py-1.5">
          <div className="flex items-center gap-1.5">
            {Array.from({ length: bossHud.giftsTotal }).map((_, idx) => {
              const rescued = idx < bossHud.giftsDelivered;
              return (
                <img
                  key={idx}
                  src={rescued ? '/ui/icons/gift.svg' : '/ui/icons/gift-empty.svg'}
                  alt=""
                  draggable={false}
                  className={`h-4 w-4 transition-transform duration-200 ${
                    rescued ? 'scale-105' : 'opacity-30'
                  }`}
                />
              );
            })}
          </div>

          {bossHud.carryingGift && (
            <>
              <span className="ht-hud-sep" />
              <span className="text-xs font-bold text-[var(--ht-pine-glow)]">Về vòng xanh</span>
            </>
          )}
        </div>

        {/* Transient frameless 1-line whisper */}
        {captionVisible && (
          <div
            ref={captionWrapRef}
            className="max-w-sm text-center text-xs font-semibold text-[var(--ht-ink-light)] transition-opacity duration-150"
            style={{ textShadow: '0 1px 6px rgba(0,0,0,0.92), 0 0 12px rgba(0,0,0,0.75)' }}
          >
            {bossHud.statusText}
          </div>
        )}
      </div>

      {/* Player lives, Knight-packed snowball ammo & 60fps Giant-Charge gauge grouped cleanly at bottom-center */}
      <div className="pointer-events-none fixed inset-x-0 bottom-3.5 z-36 flex flex-col items-center gap-1.5 px-3 select-none">
        <div
          ref={chargeWrapRef}
          style={{ display: 'none' }}
          className="ht-hud-bar items-center gap-2 px-2.5 py-1"
        >
          <div className="relative h-2 w-32 overflow-hidden rounded-xs bg-black/45">
            <div
              ref={chargeFillRef}
              className="h-full w-full origin-left will-change-transform"
              style={{ transform: 'scaleX(0)', background: 'var(--ht-lantern)' }}
            />
            {/* Exact 55% Giant Snowball threshold tick mark */}
            <div
              className="absolute inset-y-0 w-0.5 bg-white/80"
              style={{ left: '55%' }}
            />
          </div>
          <span
            ref={chargeLabelRef}
            className="min-w-13 text-right text-[11px] font-bold tabular-nums"
            style={{ color: 'var(--ht-lantern)' }}
          >
            0%
          </span>
        </div>

        <div className="ht-hud-bar flex items-center gap-2.5 px-3 py-1.5">
          <div className="flex items-center gap-1.5">
            {Array.from({ length: bossHud.playerMaxHp }).map((_, idx) => {
              const alive = idx < bossHud.playerHp;
              return (
                <img
                  key={idx}
                  src={alive ? '/ui/icons/heart-filled.svg' : '/ui/icons/heart-empty.svg'}
                  alt=""
                  draggable={false}
                  className={`h-4 w-4 transition-transform duration-200 ${
                    alive ? 'scale-100' : 'scale-90 opacity-30'
                  }`}
                />
              );
            })}
          </div>

          <span className="ht-hud-sep" />

          <span
            className={`flex items-center gap-1.5 text-xs font-bold tabular-nums ${
              bossHud.snowballAmmo <= 0
                ? 'text-[var(--ht-danger)]'
                : bossHud.snowballAmmo <= 2
                  ? 'text-[var(--ht-amber-warn)]'
                  : 'text-[var(--ht-frost)]'
            }`}
            title="Cầu tuyết Hiệp Sĩ nặn sẵn, về vòng xanh để hồi đầy"
          >
            <span className="inline-block h-3 w-3 rounded-full bg-current shadow-[0_0_6px_currentColor]" />
            {bossHud.snowballAmmo}/{bossHud.snowballMaxAmmo}
            {bossHud.snowballAmmo <= 0 && (
              <span className="ml-0.5 text-[11px] font-semibold">Về vòng xanh</span>
            )}
          </span>
        </div>
      </div>
    </>
  );
}
