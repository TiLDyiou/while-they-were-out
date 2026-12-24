import { useEffect } from 'react';
import { useGameStore } from '../../stores/useGameStore';

export function GreetingToast() {
  const toast = useGameStore((s) => s.activeToast);
  const dismissToast = useGameStore((s) => s.dismissToast);
  const setMainCardOpen = useGameStore((s) => s.setMainCardOpen);
  const isMobile = useGameStore((s) => s.isMobile);

  useEffect(() => {
    if (!toast) return;
    const ms = toast.kind === 'milestone' ? 12500 : 9500;
    const id = window.setTimeout(() => dismissToast(toast.id), ms);
    return () => window.clearTimeout(id);
  }, [toast, dismissToast]);

  if (!toast) return null;

  return (
    <div
      className={`pointer-events-none fixed inset-x-0 z-35 flex justify-center px-3 ${
        isMobile ? 'top-12' : 'top-16 sm:top-20'
      }`}
    >
      <div
        className={`pointer-events-auto ht-toast relative flex w-full items-start ${
          isMobile ? 'max-w-xs gap-1.5 px-2.5 py-1.5' : 'max-w-md gap-2.5 px-4 py-3'
        }`}
        onPointerDown={(e) => e.stopPropagation()}
      >
        <div className="min-w-0 flex-1">
          {toast.title && (
            <div
              className={`truncate font-bold text-[var(--ht-lantern)] ${isMobile ? 'text-xs' : 'text-sm'}`}
            >
              {toast.title}
            </div>
          )}
          <p
            className={`${toast.title ? 'mt-0.5' : ''} font-medium leading-snug text-[var(--ht-ink-light)] ${
              isMobile ? 'text-xs' : 'text-sm sm:text-base'
            }`}
          >
            {toast.message}
          </p>
          {toast.actionLabel && (
            <button
              type="button"
              onClick={() => {
                dismissToast(toast.id);
                setMainCardOpen(true);
              }}
              className="ui-btn-red mt-2 px-3 py-0.5 text-xs"
            >
              {toast.actionLabel}
            </button>
          )}
        </div>
        <button
          type="button"
          onClick={() => dismissToast(toast.id)}
          className="ht-hud-action -mr-1 -mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center"
          aria-label="Đóng thông báo"
        >
          <img src="/ui/icons/close.svg" alt="" draggable={false} className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
