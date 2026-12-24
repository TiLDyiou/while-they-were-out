import { railBuilderActionsRef, useGameStore } from '../../stores/useGameStore';
import { KeyPromptIcon } from './KeyPromptIcon';

export function RailBuilderHud() {
  const railBuilderOpen = useGameStore((s) => s.railBuilderOpen);
  const activeCutscene = useGameStore((s) => s.activeCutscene);
  const missionGuide = useGameStore((s) => s.missionGuide);
  const hud = useGameStore((s) => s.railBuilderHud);

  if (!railBuilderOpen || activeCutscene || missionGuide || !hud) return null;

  const allHousesDone = hud.served >= hud.totalCabins;

  return (
    <div className="pointer-events-none fixed inset-0 z-38 flex flex-col items-center justify-between px-3 py-3 select-none">
      {/* Top status bar + clean 1-line live guidance whisper */}
      <div className="flex flex-col items-center gap-1.5">
        <div className="ht-hud-bar flex items-center gap-3 px-3.5 py-1.5">
          <span
            className={`flex items-center gap-1.5 text-xs font-bold tabular-nums ${
              allHousesDone ? 'text-[var(--ht-pine-glow)]' : 'text-[var(--ht-ink-light)]'
            }`}
            title="Số ngôi nhà đã nối qua"
          >
            <img src="/ui/icons/house.svg" alt="" draggable={false} className="h-3.5 w-3.5" />
            {hud.served}/{hud.totalCabins}
          </span>

          <span className="ht-hud-sep" />

          <span
            className={`flex items-center gap-1.5 text-xs font-bold tabular-nums ${
              hud.count >= hud.budget ? 'text-[var(--ht-danger)]' : 'text-[var(--ht-frost)]'
            }`}
            title="Số mảnh ray đã dùng"
          >
            <img src="/ui/icons/train-track.svg" alt="" draggable={false} className="h-3.5 w-3.5" />
            {hud.count}/{hud.budget}
          </span>

          <span className="ht-hud-sep" />

          <span
            className="flex items-center gap-1 text-xs font-semibold tabular-nums text-[var(--ht-ink-muted-light)]"
            title="Độ cao bay"
          >
            <img src="/ui/icons/altitude.svg" alt="" draggable={false} className="h-3.5 w-3.5" />
            {hud.altitude}m
          </span>

          <span className="ht-hud-sep" />

          <span
            className={`flex items-center gap-1 text-xs font-bold ${
              hud.testing
                ? 'text-[var(--ht-frost)]'
                : hud.hoverTrimCount > 0
                  ? 'text-[var(--ht-amber-warn)]'
                  : hud.deadEnd
                    ? 'text-[var(--ht-danger)]'
                    : hud.painting
                      ? 'text-[var(--ht-frost)]'
                      : hud.closed
                        ? 'text-[var(--ht-pine-glow)]'
                        : 'text-[var(--ht-lantern)]'
            }`}
            title={
              hud.deadEnd
                ? 'Đường hiện tại bị kẹt ngõ cụt, bấm U để lùi lại'
                : hud.closed
                  ? 'Đã khép vòng'
                  : 'Chưa khép vòng'
            }
          >
            {hud.hoverTrimCount > 0 ? (
              `-${hud.hoverTrimCount}`
            ) : hud.deadEnd ? (
              'Kẹt lối'
            ) : hud.testing ? (
              'Chạy thử'
            ) : hud.closed ? (
              'Khép vòng'
            ) : hud.painting ? (
              'Đang vẽ'
            ) : (
              'Mở vòng'
            )}
          </span>
        </div>

        {hud.message && (
          <p
            className="max-w-xl text-center text-xs sm:text-sm font-semibold text-[var(--ht-ink-light)]"
            style={{ textShadow: '0 1px 6px rgba(0,0,0,0.92), 0 0 12px rgba(0,0,0,0.75)' }}
          >
            {hud.message}
          </p>
        )}
      </div>

      {/* Bottom action dock — flush flat segments with native Kenney key sprites */}
      <div
        className="pointer-events-auto ht-hud-bar flex items-center gap-1 px-2 py-1"
        onPointerDown={(e) => e.stopPropagation()}
      >
        <span
          className={`flex items-center gap-1.5 px-2 py-1 text-xs font-semibold ${
            hud.painting ? 'text-[var(--ht-frost)]' : 'text-[var(--ht-ink-muted-light)]'
          }`}
          title="Giữ chuột trái hoặc F để vẽ ray"
        >
          <KeyPromptIcon name="f" className="h-4.5 w-4.5" />
          <span>Vẽ</span>
        </span>

        <span className="ht-hud-sep" />

        <button
          type="button"
          disabled={hud.testing || hud.count <= 1}
          onClick={() => railBuilderActionsRef.undo()}
          title="Hoàn tác hoặc cắt về ô đang đánh dấu"
          className={`ht-hud-action flex items-center gap-1.5 px-2 py-1 text-xs font-semibold ${
            hud.hoverTrimCount > 0 ? 'text-[var(--ht-amber-warn)]' : ''
          }`}
        >
          <KeyPromptIcon name="u" className="h-4.5 w-4.5" />
          <span>{hud.hoverTrimCount > 0 ? `Cắt -${hud.hoverTrimCount}` : 'Hoàn tác'}</span>
        </button>

        <span className="ht-hud-sep" />

        <button
          type="button"
          disabled={hud.testing || hud.count <= 1}
          onClick={() => railBuilderActionsRef.clear()}
          title="Xóa toàn bộ ray để vẽ lại từ đầu"
          className="ht-hud-action flex items-center gap-1.5 px-2 py-1 text-xs font-semibold"
        >
          <KeyPromptIcon name="r" className="h-4.5 w-4.5" />
          <span>Xóa hết</span>
        </button>

        <span className="ht-hud-sep" />

        <button
          type="button"
          disabled={hud.testing || hud.hintActive || hud.hintsLeft <= 0}
          onClick={() => railBuilderActionsRef.toggleHint()}
          title="Xem gợi ý nhanh trong 2 giây"
          className={`ht-hud-action flex items-center gap-1.5 px-2 py-1 text-xs font-semibold ${
            hud.hintActive ? 'text-[var(--ht-lantern)]' : ''
          }`}
        >
          <KeyPromptIcon name="h" className="h-4.5 w-4.5" />
          <span className="tabular-nums">Gợi ý ({hud.hintsLeft})</span>
        </button>
      </div>
    </div>
  );
}
