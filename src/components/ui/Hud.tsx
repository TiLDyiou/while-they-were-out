import { useEffect, useState } from 'react';
import { LIGHTING_PRESETS } from '../../config/graphics';
import {
  actionTriggerRef,
  cookieDropsRef,
  finaleFailReasonRef,
  inputRef,
  playerPosRef,
  sleighRideAnchorRef,
  useGameStore,
} from '../../stores/useGameStore';
import { playToyClackSfx } from '../../utils/soundEffects';
import { KeyPromptIcon, UiCheckboxIcon } from './KeyPromptIcon';
import { MiniMapHud } from './MiniMapHud';

function FpsStatsPanel({ stopProp }: { stopProp: (e: React.PointerEvent) => void }) {
  const stats = useGameStore((s) => s.stats);
  return (
    <div
      className="pointer-events-auto ht-hud-bar px-3 py-1.5 font-mono text-[11px] tabular-nums"
      onPointerDown={stopProp}
    >
      <div className="flex items-center justify-between gap-3">
        <span className="text-[var(--ht-ink-muted-light)]">FPS</span>
        <span
          className={
            stats.fps >= 50
              ? 'text-[var(--ht-pine-glow)]'
              : stats.fps >= 30
                ? 'text-[var(--ht-lantern)]'
                : 'text-[var(--ht-danger)]'
          }
        >
          {stats.fps}
        </span>
      </div>
    </div>
  );
}

export function Hud() {
  const gameMode = useGameStore((s) => s.gameMode);
  const zoneBanner = useGameStore((s) => s.zoneBanner);
  const bossHudActive = useGameStore((s) => Boolean(s.bossHud?.active));
  const sleighHud = useGameStore((s) => s.sleighHud);
  const finaleUnlocked = useGameStore((s) => s.finaleUnlocked);
  const isMobile = useGameStore((s) => s.isMobile);
  const quality = useGameStore((s) => s.quality);
  const lighting = useGameStore((s) => s.lighting);
  const lightingAuto = useGameStore((s) => s.lightingAuto);
  const showStats = useGameStore((s) => s.showStats);
  const sfxEnabled = useGameStore((s) => s.sfxEnabled);
  const pointerLocked = useGameStore((s) => s.pointerLocked);
  const nearbyPrompt = useGameStore((s) => s.nearbyPrompt);
  const activeCutscene = useGameStore((s) => s.activeCutscene);
  const missionGuide = useGameStore((s) => s.missionGuide);
  const finaleDeliveryActive = useGameStore((s) => s.finaleDeliveryActive);
  const magicTilesOpen = useGameStore((s) => s.magicTilesOpen);
  const railBuilderOpen = useGameStore((s) => s.railBuilderOpen);
  const cardOpen = useGameStore((s) => s.cardOpen);

  const toggleLighting = useGameStore((s) => s.toggleLighting);
  const syncRealtimeLighting = useGameStore((s) => s.syncRealtimeLighting);
  const toggleQuality = useGameStore((s) => s.toggleQuality);
  const toggleStats = useGameStore((s) => s.toggleStats);
  const toggleSfx = useGameStore((s) => s.toggleSfx);
  const setCardOpen = useGameStore((s) => s.setCardOpen);
  const showToast = useGameStore((s) => s.showToast);
  const returnToTitle = useGameStore((s) => s.returnToTitle);

  const [settingsOpen, setSettingsOpen] = useState(false);

  useEffect(() => {
    if (!lightingAuto) return;
    syncRealtimeLighting();
    const id = window.setInterval(syncRealtimeLighting, 60_000);
    return () => window.clearInterval(id);
  }, [lightingAuto, syncRealtimeLighting]);

  if (
    gameMode === 'title' ||
    activeCutscene !== null ||
    missionGuide !== null ||
    magicTilesOpen ||
    railBuilderOpen ||
    cardOpen
  ) {
    return null;
  }

  const lightPreset = LIGHTING_PRESETS[lighting];
  const stopProp = (e: React.PointerEvent) => e.stopPropagation();

  const requestPointerLock = () => {
    const canvas = document.querySelector('canvas');
    if (document.pointerLockElement) {
      document.exitPointerLock?.();
      return;
    }
    try {
      const req = canvas?.requestPointerLock?.() as unknown as Promise<void> | undefined;
      req?.catch?.(() => {});
    } catch {
      // ignore transient browser cooldown after Escape
    }
  };

  return (
    <div className="pointer-events-none fixed inset-0 z-30 flex flex-col justify-between p-3 sm:p-4 select-none">
      {/* Top Bar */}
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 flex-col gap-1.5">
          {finaleUnlocked && (
            <div className="pointer-events-auto flex items-center gap-1.5" onPointerDown={stopProp}>
              <button
                type="button"
                onClick={() => setCardOpen(true)}
                className="ht-hud-prompt px-4 py-1.5 text-[15px] font-semibold text-[var(--ht-lantern)]"
              >
                Xem Thiệp
              </button>
            </div>
          )}

          {sleighHud?.active ? (
            <div
              className={`pointer-events-auto flex items-center gap-2.5 px-3 py-1.5 text-xs ${
                sleighHud.stunned ? 'ht-hud-bar-danger' : 'ht-hud-bar'
              }`}
              onPointerDown={stopProp}
            >
              {sleighHud.canDropGifts && (
                <>
                  <span className="flex items-center gap-1.5 font-bold tabular-nums">
                    <img src="/ui/icons/gift.svg" alt="" draggable={false} className="h-3.5 w-3.5" />
                    {sleighHud.delivered}/{sleighHud.total}
                  </span>
                  {sleighHud.hp !== null && (
                    <>
                      <span className="ht-hud-sep" />
                      <span className="flex items-center gap-1" title="Số lượt chịu đòn còn lại">
                        {Array.from({ length: sleighHud.maxHp }, (_, idx) => {
                          const alive = idx < (sleighHud.hp ?? 0);
                          return (
                            <img
                              key={idx}
                              src={alive ? '/ui/icons/heart-filled.svg' : '/ui/icons/heart-empty.svg'}
                              alt=""
                              draggable={false}
                              className={`h-3.5 w-3.5 ${alive ? '' : 'opacity-30'}`}
                            />
                          );
                        })}
                      </span>
                    </>
                  )}
                  {sleighHud.timeLeftSec !== null && (
                    <>
                      <span className="ht-hud-sep" />
                      <span
                        className={`flex items-center gap-1 font-mono text-xs font-bold tabular-nums ${
                          sleighHud.timeLeftSec <= 15 ? 'text-[var(--ht-danger)]' : 'text-[var(--ht-lantern)]'
                        }`}
                      >
                        <img src="/ui/icons/clock.svg" alt="" draggable={false} className="h-3.5 w-3.5" />
                        {`${Math.floor(sleighHud.timeLeftSec / 60)}:${String(sleighHud.timeLeftSec % 60).padStart(2, '0')}`}
                      </span>
                    </>
                  )}
                  <span className="ht-hud-sep" />
                </>
              )}
              <span className="flex items-center gap-1 font-semibold tabular-nums text-[var(--ht-ink-muted-light)]">
                <img src="/ui/icons/altitude.svg" alt="" draggable={false} className="h-3.5 w-3.5" />
                {sleighHud.altitude}m
              </span>
              {sleighHud.landed ? (
                <>
                  <span className="ht-hud-sep" />
                  <span className="flex items-center gap-1 text-[11px] font-bold text-[var(--ht-pine-glow)]">
                    <KeyPromptIcon name={isMobile ? 'tap' : 'e'} className="h-4 w-4" />
                    <span>Xuống xe</span>
                  </span>
                </>
              ) : sleighHud.canDropGifts ? (
                <>
                  <span className="ht-hud-sep" />
                  <button
                    type="button"
                    onClick={() => {
                      sleighRideAnchorRef.dropCount += 1;
                    }}
                    title="Thả quà"
                    className={`ht-hud-action flex items-center gap-1 px-1.5 py-0.5 text-[11px] font-bold ${
                      sleighHud.overTarget ? 'text-[var(--ht-pine-glow)]' : 'text-[var(--ht-lantern)]'
                    }`}
                  >
                    <KeyPromptIcon name={isMobile ? 'tap' : 'f'} className="h-4 w-4" />
                    <span>{sleighHud.overTarget ? 'Thả ngay' : 'Thả quà'}</span>
                  </button>
                </>
              ) : null}
            </div>
          ) : finaleDeliveryActive ? (
            <div className="ht-quest-bar flex w-fit max-w-lg items-center gap-2.5 px-4 py-2.5 text-sm sm:text-[15px] font-semibold">
              <img src="/ui/icons/gift.svg" alt="" draggable={false} className="h-5 w-5 shrink-0" />
              <span className="leading-snug">
                {finaleFailReasonRef.remainingGifts < 10 && finaleFailReasonRef.remainingGifts > 0
                  ? `Lên xe tuần lộc phát nốt ${finaleFailReasonRef.remainingGifts} hộp quà (${finaleFailReasonRef.nextSeconds}s)`
                  : finaleFailReasonRef.nextSeconds < 90
                    ? `Lên xe tuần lộc phát 10 hộp quà (${finaleFailReasonRef.nextSeconds}s)`
                    : 'Lên xe tuần lộc phát 10 hộp quà'}
              </span>
            </div>
          ) : (
            zoneBanner && !bossHudActive && (
              <div className="ht-quest-bar flex w-fit max-w-lg items-center gap-2.5 px-4 py-2.5 text-sm sm:text-[15px] font-semibold">
                <img
                  src="/ui/adventure/minimap_icon_exclamation_yellow.png"
                  alt=""
                  draggable={false}
                  className="h-5 w-5 shrink-0 object-contain drop-shadow"
                />
                <span className="min-w-0 leading-snug">
                  {zoneBanner.text ? (
                    <>
                      <span className="font-bold text-[var(--ht-lantern)]">{zoneBanner.text}:</span>{' '}
                      {zoneBanner.hint}
                    </>
                  ) : (
                    zoneBanner.hint
                  )}
                </span>
              </div>
            )
          )}
        </div>

        {/* Right: Settings + Circular Minimap */}
        <div className="flex shrink-0 flex-col items-end gap-2">
          <div className="flex items-start gap-2">
            <button
              type="button"
              onPointerDown={stopProp}
              onClick={() => setSettingsOpen((v) => !v)}
              aria-label="Cài đặt"
              title="Cài đặt"
              className={`pointer-events-auto flex h-10 w-10 items-center justify-center ${
                settingsOpen ? 'ui-btn-red' : 'ht-hud-prompt'
              }`}
            >
              <img src="/ui/icons/settings.svg" alt="" draggable={false} className="h-5 w-5" />
            </button>
            <MiniMapHud />
          </div>

          {settingsOpen && (
            <div
              className="pointer-events-auto ui-panel-parchment z-40 flex w-60 flex-col gap-0.5 p-2 text-xs"
              onPointerDown={stopProp}
            >
              {finaleUnlocked && (
                <button
                  type="button"
                  onClick={() => {
                    setSettingsOpen(false);
                    setCardOpen(true);
                  }}
                  className="ht-menu-row px-2.5 py-1.5 text-left font-bold"
                >
                  Mở Thiệp Đêm 24
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setSettingsOpen(false);
                  playToyClackSfx();
                  const fx = Math.sin(playerPosRef.yaw);
                  const fz = Math.cos(playerPosRef.yaw);
                  cookieDropsRef.current.push({
                    x: playerPosRef.x + fx * 1.8,
                    z: playerPosRef.z + fz * 1.8,
                    expiresAt: performance.now() + 12_000,
                  });
                  showToast({
                    kind: 'pet',
                    icon: '',
                    title: '',
                    message: 'Đã thả đĩa bánh quy, thú cưng gần đây sẽ chạy lại ăn.',
                  });
                }}
                className="ht-menu-row px-2.5 py-1.5 text-left font-semibold"
              >
                Thả đĩa bánh quy
              </button>

              <div className="ui-divider-brown my-1" />

              <button
                type="button"
                onClick={toggleLighting}
                className="ht-menu-row flex items-center justify-between px-2.5 py-1.5"
              >
                <span className="text-[var(--ht-ink-muted-dark)]">Ánh sáng</span>
                <span className="font-bold">{lightPreset.label}</span>
              </button>
              <button
                type="button"
                onClick={toggleQuality}
                className="ht-menu-row flex items-center justify-between px-2.5 py-1.5"
              >
                <span className="text-[var(--ht-ink-muted-dark)]">Đồ họa</span>
                <span className="font-bold">{quality === 'high' ? 'High' : 'Low'}</span>
              </button>
              <button
                type="button"
                onClick={toggleSfx}
                className="ht-menu-row flex items-center justify-between px-2.5 py-1.5"
              >
                <span className="text-[var(--ht-ink-muted-dark)]">Âm thanh</span>
                <span className="flex items-center gap-1.5 font-semibold">
                  <span>{sfxEnabled ? 'Bật' : 'Tắt'}</span>
                  <UiCheckboxIcon checked={sfxEnabled} />
                </span>
              </button>
              <button
                type="button"
                onClick={toggleStats}
                className="ht-menu-row flex items-center justify-between px-2.5 py-1.5"
              >
                <span className="text-[var(--ht-ink-muted-dark)]">Hiện FPS</span>
                <span className="flex items-center gap-1.5 font-semibold">
                  <span>{showStats ? 'Bật' : 'Tắt'}</span>
                  <UiCheckboxIcon checked={showStats} />
                </span>
              </button>
              {!isMobile && (
                <button
                  type="button"
                  onClick={requestPointerLock}
                  className="ht-menu-row hidden items-center justify-between px-2.5 py-1.5 sm:flex"
                >
                  <span className="text-[var(--ht-ink-muted-dark)]">Khóa chuột</span>
                  <span className="flex items-center gap-1.5 font-semibold">
                    <span>{pointerLocked ? 'Đang bật' : 'Tắt'}</span>
                    <UiCheckboxIcon checked={pointerLocked} />
                  </span>
                </button>
              )}

              <div className="ui-divider-brown my-1" />
              <button
                type="button"
                onClick={() => {
                  setSettingsOpen(false);
                  returnToTitle();
                }}
                className="ui-btn-red px-2.5 py-1 text-center text-xs"
              >
                Về Màn hình chính
              </button>
            </div>
          )}

          {showStats && <FpsStatsPanel stopProp={stopProp} />}
        </div>
      </div>

      {/* Bottom contextual interaction prompt — single flat carved-walnut bar with native Kenney key sprite */}
      {nearbyPrompt && (
        <div
          className="pointer-events-auto mb-28 flex flex-wrap items-center justify-center gap-2 sm:mb-3"
          onPointerDown={stopProp}
        >
          <button
            type="button"
            onPointerDown={() => {
              inputRef.interactHeld = true;
              actionTriggerRef.interactCount += 1;
            }}
            onPointerUp={() => {
              inputRef.interactHeld = false;
            }}
            onPointerLeave={() => {
              inputRef.interactHeld = false;
            }}
            onPointerCancel={() => {
              inputRef.interactHeld = false;
            }}
            className="ht-hud-prompt flex max-w-[92vw] items-center gap-2.5 px-4 py-2 text-base font-medium"
          >
            <KeyPromptIcon name={isMobile ? 'tap' : 'e'} className="h-6 w-6" />
            <span className="truncate">{nearbyPrompt.label}</span>
          </button>
          {nearbyPrompt.secondaryLabel && (
            <button
              type="button"
              onPointerDown={(e) => {
                e.stopPropagation();
                actionTriggerRef.recruitCount += 1;
              }}
              className="ht-hud-prompt flex items-center gap-2.5 px-4 py-2 text-[15px] font-medium text-[var(--ht-ink-muted-light)]"
            >
              <KeyPromptIcon name={isMobile ? 'tap' : 'r'} className="h-5.5 w-5.5" />
              <span className="truncate">{nearbyPrompt.secondaryLabel}</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}
