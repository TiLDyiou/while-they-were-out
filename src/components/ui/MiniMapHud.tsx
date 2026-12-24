import { useEffect, useRef } from 'react';
import { AUTHOR_CONFIG } from '../../config/greetings';
import { dioramaZonesRef, playerPosRef, useGameStore } from '../../stores/useGameStore';

const MAP_HALF = 44;

function toPct(worldX: number, worldZ: number): { left: number; top: number } {
  const nx = Math.max(-0.84, Math.min(0.84, worldX / MAP_HALF));
  const nz = Math.max(-0.84, Math.min(0.84, worldZ / MAP_HALF));
  return {
    left: 50 + nx * 46,
    top: 50 + nz * 46,
  };
}

export function MiniMapHud() {
  const gameMode = useGameStore((s) => s.gameMode);
  const zonesDone = useGameStore((s) => s.zonesDone);
  const giftsMissingDiscovered = useGameStore((s) => s.giftsMissingDiscovered);
  const arrowRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    if (gameMode === 'title') return;
    let raf = 0;
    let lastX = NaN;
    let lastZ = NaN;
    let lastYaw = NaN;
    const tick = () => {
      const el = arrowRef.current;
      if (el) {
        const px = playerPosRef.x;
        const pz = playerPosRef.z;
        const pyaw = playerPosRef.yaw;
        if (
          Number.isFinite(px) &&
          Number.isFinite(pz) &&
          Number.isFinite(pyaw) &&
          (Number.isNaN(lastX) ||
            Math.abs(px - lastX) > 0.02 ||
            Math.abs(pz - lastZ) > 0.02 ||
            Math.abs(pyaw - lastYaw) > 0.005)
        ) {
          lastX = px;
          lastZ = pz;
          lastYaw = pyaw;
          const pos = toPct(px, pz);
          const deg = 180 - (pyaw * 180) / Math.PI;
          el.style.left = `${pos.left}%`;
          el.style.top = `${pos.top}%`;
          el.style.transform = `translate(-50%, -50%) rotate(${deg}deg)`;
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [gameMode]);

  if (gameMode === 'title') return null;

  const zones = dioramaZonesRef.current;
  const authorPos = toPct(AUTHOR_CONFIG.position[0], AUTHOR_CONFIG.position[2]);

  return (
    <div
      className="pointer-events-none relative h-24 w-24 sm:h-28 sm:w-28 select-none drop-shadow-[0_6px_14px_rgba(0,0,0,0.6)]"
      aria-label="Bản đồ thị trấn"
    >
      <div className="absolute inset-2 overflow-hidden rounded-full bg-[#162238]/88 shadow-inner">
        <div className="absolute left-1/2 top-0 bottom-0 w-2 -translate-x-1/2 bg-slate-500/35" />
        <div className="absolute top-1/2 left-0 right-0 h-2 -translate-y-1/2 bg-slate-500/35" />
        <div className="absolute left-1/2 top-1/2 h-7 w-7 -translate-x-1/2 -translate-y-1/2 rounded-full border border-amber-300/45 bg-amber-400/15" />

        <img
          src="/ui/adventure/minimap_icon_star_yellow.png"
          alt="Cây thông"
          draggable={false}
          className={`absolute left-1/2 top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 object-contain ${
            zonesDone.mageCorner && zonesDone.railPond && !giftsMissingDiscovered ? 'animate-pulse scale-115' : ''
          }`}
        />

        {zones &&
          (['mageCorner', 'railPond', 'snowfield'] as const).map((zKey) => {
            const done = zonesDone[zKey];
            const unlocked =
              zKey === 'mageCorner'
                ? true
                : zKey === 'railPond'
                  ? zonesDone.mageCorner
                  : zonesDone.mageCorner && zonesDone.railPond && giftsMissingDiscovered;
            if (!done && !unlocked) return null;
            const z = zones[zKey];
            const p = toPct(z.x, z.z);
            return (
              <img
                key={zKey}
                src={
                  done
                    ? '/ui/adventure/checkbox_brown_checked.png'
                    : '/ui/adventure/minimap_icon_exclamation_yellow.png'
                }
                alt={zKey}
                draggable={false}
                className={`absolute h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 object-contain ${
                  !done ? 'animate-pulse' : 'opacity-85'
                }`}
                style={{ left: `${p.left}%`, top: `${p.top}%` }}
              />
            );
          })}

        <img
          src="/ui/adventure/minimap_icon_jewel_red.png"
          alt="tildy"
          draggable={false}
          className="absolute h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 object-contain"
          style={{ left: `${authorPos.left}%`, top: `${authorPos.top}%` }}
        />

        <img
          ref={arrowRef}
          src="/ui/adventure/minimap_arrow_a.png"
          alt="Bạn"
          draggable={false}
          className="absolute left-1/2 top-[62%] h-4 w-4 -translate-x-1/2 -translate-y-1/2 object-contain drop-shadow"
        />
      </div>

      <img
        src="/ui/adventure/minimap_ring_brown_detail.png"
        alt=""
        draggable={false}
        className="absolute inset-0 h-full w-full object-contain"
      />
      <img
        src="/ui/adventure/minimap_compass_toon_n.png"
        alt="Bắc"
        draggable={false}
        className="absolute -top-1.5 left-1/2 h-4 w-4 -translate-x-1/2 object-contain drop-shadow"
      />
    </div>
  );
}
