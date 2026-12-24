import { useEffect, useState } from 'react';
import {
  buildCardParagraphs,
  CARD_TEMPLATES,
} from '../../config/storyNight24';
import { useGameStore } from '../../stores/useGameStore';
import { playGiftOpenSfx } from '../../utils/soundEffects';

function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.split(' ');
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = w;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function exportNight24CardPng(paragraphs: readonly string[]) {
  const W = 1080;
  const H = 640;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#fdf6e7');
  bg.addColorStop(1, '#f3e3c6');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  ctx.strokeStyle = '#7a4d2c';
  ctx.lineWidth = 10;
  ctx.strokeRect(32, 32, W - 64, H - 64);
  ctx.strokeStyle = '#c99b5b';
  ctx.lineWidth = 3;
  ctx.strokeRect(48, 48, W - 96, H - 96);

  ctx.fillStyle = '#5a2e16';
  ctx.font = '700 48px "Bricolage Grotesque", "Signika", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('While They Were Out', W / 2, 132);

  ctx.strokeStyle = '#c99b5b';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(220, 166);
  ctx.lineTo(W - 220, 166);
  ctx.stroke();

  ctx.textAlign = 'left';
  ctx.fillStyle = '#8a5a36';
  ctx.font = '600 26px "Signika", system-ui, sans-serif';
  ctx.fillText('Gửi Bạn,', 104, 224);

  ctx.fillStyle = '#3b2414';
  ctx.font = '500 28px "Signika", system-ui, sans-serif';
  let y = 286;
  const maxTextW = W - 208;

  for (const para of paragraphs) {
    const lines = wrapLines(ctx, para, maxTextW);
    for (const ln of lines) {
      ctx.fillText(ln, 104, y);
      y += 42;
    }
    y += 22;
  }

  const link = document.createElement('a');
  link.download = 'thiep-giang-sinh.png';
  link.href = canvas.toDataURL('image/png');
  link.click();
}

export function Night24CardModal() {
  const open = useGameStore((s) => s.cardOpen);
  const zoneBranches = useGameStore((s) => s.zoneBranches);
  const finaleMethod = useGameStore((s) => s.storyStats.finaleMethod);
  const enterSandboxMode = useGameStore((s) => s.enterSandboxMode);

  const [variantIdx] = useState(() =>
    Math.floor(Math.random() * CARD_TEMPLATES.length)
  );
  const [watchingIntro, setWatchingIntro] = useState(false);

  useEffect(() => {
    if (open) setWatchingIntro(false);
  }, [open]);

  if (!open) return null;

  const choices = {
    snowfield: zoneBranches.snowfield,
    mageCorner: zoneBranches.mageCorner,
    finale: finaleMethod,
  };
  const paragraphs = buildCardParagraphs(choices, variantIdx);

  const handleDownload = () => {
    playGiftOpenSfx();
    exportNight24CardPng(paragraphs);
  };

  if (watchingIntro) {
    return (
      <div
        className="pointer-events-none fixed inset-0 z-50 flex items-end justify-center p-4 pb-5 select-none"
        onPointerDown={(e) => e.stopPropagation()}
      >
        <div className="pointer-events-auto flex flex-wrap items-center justify-center gap-2.5">
          <button
            type="button"
            onClick={() => setWatchingIntro(false)}
            className="ui-btn-red px-5 py-2 text-xs sm:text-sm shadow-xl"
          >
            Mở lại thiệp
          </button>
          <button
            type="button"
            onClick={enterSandboxMode}
            className="ui-btn-wood px-5 py-2 text-xs sm:text-sm shadow-xl"
          >
            Ở lại chơi tự do
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center p-3 pt-10 select-none"
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="pointer-events-auto relative flex max-h-[86vh] w-full max-w-md flex-col ui-panel-parchment px-4 pt-8 pb-3.5 shadow-2xl">
        <div className="ui-banner-hanging absolute -top-9 left-1/2 -translate-x-1/2 flex items-center justify-center px-12 pt-[19px] pb-[12px] whitespace-nowrap">
          <h2 className="font-display text-base sm:text-lg font-bold leading-tight text-center">
            Quà Tặng Từ Thị Trấn
          </h2>
        </div>
        <button
          type="button"
          onClick={() => setWatchingIntro(true)}
          className="ui-btn-close absolute -top-3 -right-2 z-10"
          aria-label="Đóng thiệp để xem intro"
        >
          <span className="sr-only">×</span>
        </button>

        <div className="overflow-y-auto px-1">
          <p className="mt-1 px-0.5 text-xs font-semibold text-[var(--ht-ink-muted-dark)]">
            Gửi <span className="font-bold text-[var(--ht-ink-dark)]">Bạn</span>,
          </p>

          <div className="ht-well mt-2 space-y-2 px-3.5 py-3 text-xs sm:text-sm leading-relaxed">
            {paragraphs.map((p, idx) => (
              <p key={idx}>{p}</p>
            ))}
          </div>

          <div className="ui-divider-brown my-3" />

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <button
              type="button"
              onClick={handleDownload}
              className="ui-btn-red px-3 py-2 text-xs"
            >
              Lưu lại thiệp
            </button>
            <button
              type="button"
              onClick={enterSandboxMode}
              className="ui-btn-wood px-3 py-2 text-xs"
            >
              Ở lại chơi tự do
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
