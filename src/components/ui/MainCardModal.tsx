import { useEffect, useState } from 'react';
import { MAIN_GREETING } from '../../config/greetings';
import { celebrationTriggerRef, useGameStore } from '../../stores/useGameStore';
import { playBellSfx } from '../../utils/soundEffects';

export function MainCardModal() {
  const open = useGameStore((s) => s.mainCardOpen);
  const setOpen = useGameStore((s) => s.setMainCardOpen);
  const giftsCount = useGameStore((s) => s.giftsCount);
  const litTreesCount = useGameStore((s) => s.litTreesCount);
  const snowballHits = useGameStore((s) => s.snowballHits);
  const trainHits = useGameStore((s) => s.trainHits);
  const collectedWishes = useGameStore((s) => s.collectedWishes);

  const [tab, setTab] = useState<'card' | 'wishes'>('card');

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, setOpen]);

  if (!open) return null;

  const triggerFireworks = () => {
    setOpen(false);
    celebrationTriggerRef.count += 1;
    playBellSfx();
  };

  return (
    <div
      className="ht-modal-scrim fixed inset-0 z-50 flex items-center justify-center p-4 pt-10 select-none"
      onClick={() => setOpen(false)}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div
        className="relative flex max-h-[85vh] w-full max-w-lg flex-col ui-panel-parchment px-4 pt-8 pb-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="ui-banner-ribbon absolute -top-9 left-1/2 -translate-x-1/2 px-10 pt-2 pb-4 whitespace-nowrap">
          <h2 className="font-display text-base font-bold">Thiệp Giáng Sinh</h2>
        </div>

        <button
          type="button"
          onClick={() => setOpen(false)}
          className="ui-btn-close absolute -top-3 -right-2 z-10"
          aria-label="Đóng thiệp"
        >
          <span className="sr-only">×</span>
        </button>

        {/* Flat tab bar */}
        <div className="mb-2 flex items-center justify-center gap-2">
          <button
            type="button"
            onClick={() => setTab('card')}
            className={`px-3.5 py-1 text-xs ${tab === 'card' ? 'ui-btn-wood' : 'ht-btn-vellum'}`}
          >
            Thiệp chính
          </button>
          <button
            type="button"
            onClick={() => setTab('wishes')}
            className={`px-3.5 py-1 text-xs ${tab === 'wishes' ? 'ui-btn-wood' : 'ht-btn-vellum'}`}
          >
            Đã mở ({collectedWishes.length})
          </button>
        </div>

        <div className="ui-divider-brown mb-2" />

        {/* Body */}
        <div className="overflow-y-auto px-1">
          {tab === 'card' ? (
            <div>
              <div className="text-[11px] font-bold tracking-wider uppercase text-[var(--ht-ink-muted-dark)]">
                {MAIN_GREETING.footer}
              </div>
              <h3 className="font-display mt-1 text-xl font-bold text-[var(--ht-ink-dark)]">
                {MAIN_GREETING.title}
              </h3>
              <p className="mt-0.5 text-xs text-[var(--ht-ink-muted-dark)]">
                {MAIN_GREETING.subtitle}
              </p>
              <div className="mt-3 space-y-2 text-sm leading-relaxed text-[var(--ht-ink-dark)]">
                {MAIN_GREETING.paragraphs.map((p, i) => (
                  <p key={i}>{p}</p>
                ))}
              </div>
              <p className="mt-3 text-sm font-bold text-[var(--ht-berry)]">
                {MAIN_GREETING.signature}
              </p>

              {/* Flat unified metrics strip (zero card-in-card) */}
              <div className="ht-well-dark mt-4 grid grid-cols-2 divide-x divide-[var(--ht-wood-divider)] py-2 text-center sm:grid-cols-4">
                <div className="px-2">
                  <div className="text-base font-bold tabular-nums text-[var(--ht-lantern)]">{giftsCount}</div>
                  <div className="text-[10px] text-[var(--ht-ink-muted-light)]">Quà đã mở</div>
                </div>
                <div className="px-2">
                  <div className="text-base font-bold tabular-nums text-[var(--ht-pine-glow)]">{litTreesCount}</div>
                  <div className="text-[10px] text-[var(--ht-ink-muted-light)]">Cây đã thắp</div>
                </div>
                <div className="px-2">
                  <div className="text-base font-bold tabular-nums text-[var(--ht-frost)]">{snowballHits}</div>
                  <div className="text-[10px] text-[var(--ht-ink-muted-light)]">Trúng mục tiêu</div>
                </div>
                <div className="px-2">
                  <div className="text-base font-bold tabular-nums text-[var(--ht-danger)]">{trainHits}</div>
                  <div className="text-[10px] text-[var(--ht-ink-muted-light)]">Trúng tàu</div>
                </div>
              </div>

              <button
                type="button"
                onClick={triggerFireworks}
                className="ui-btn-red mt-4 w-full px-4 py-1.5 text-sm"
              >
                Bắn pháo hoa ăn mừng
              </button>
            </div>
          ) : collectedWishes.length === 0 ? (
            <div className="py-8 text-center text-sm text-[var(--ht-ink-muted-dark)]">
              Chưa có câu nào trong sổ. Ra quảng trường mở vài hộp quà hoặc thắp sáng cây thông nhé!
            </div>
          ) : (
            <div className="divide-y divide-[var(--ht-vellum-line)]">
              {collectedWishes.map((w) => (
                <div key={w.id} className="flex items-start gap-2.5 py-2.5 first:pt-1">
                  <div className="min-w-0 flex-1">
                    {w.title && (
                      <div className="text-xs font-bold text-[var(--ht-berry)]">{w.title}</div>
                    )}
                    <p className="mt-0.5 text-xs leading-relaxed text-[var(--ht-ink-dark)]">
                      {w.message}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
