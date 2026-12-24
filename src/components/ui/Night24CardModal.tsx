import { useState } from 'react';
import {
  buildCardParagraphs,
  CARD_TEMPLATES,
} from '../../config/storyNight24';
import { useGameStore } from '../../stores/useGameStore';
import { playGiftOpenSfx, playToyClackSfx } from '../../utils/soundEffects';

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

async function exportNight24CardPng(opts: {
  snapshotUrl: string | null;
  recipient: string;
  paragraphs: readonly string[];
}) {
  const W = 1080;
  const H = 1080;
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
  ctx.fillText('While They Were Out', W / 2, 122);

  ctx.fillStyle = '#8a5a36';
  ctx.font = '600 24px "Signika", system-ui, sans-serif';
  ctx.fillText(`Gửi ${opts.recipient || 'Bạn'},`, W / 2, 168);

  const photoX = 92;
  const photoY = 205;
  const photoW = W - 184;
  const photoH = 500;

  ctx.fillStyle = '#0c162b';
  ctx.fillRect(photoX, photoY, photoW, photoH);

  if (opts.snapshotUrl) {
    await new Promise<void>((resolve) => {
      const img = new Image();
      img.onload = () => {
        const imgAspect = img.width / img.height;
        const boxAspect = photoW / photoH;
        let sx = 0;
        let sy = 0;
        let sw = img.width;
        let sh = img.height;
        if (imgAspect > boxAspect) {
          sw = img.height * boxAspect;
          sx = (img.width - sw) / 2;
        } else {
          sh = img.width / boxAspect;
          sy = (img.height - sh) / 2;
        }
        ctx.drawImage(img, sx, sy, sw, sh, photoX, photoY, photoW, photoH);
        resolve();
      };
      img.onerror = () => resolve();
      img.src = opts.snapshotUrl!;
    });
  }

  ctx.strokeStyle = '#7a4d2c';
  ctx.lineWidth = 6;
  ctx.strokeRect(photoX, photoY, photoW, photoH);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#3b2414';
  ctx.font = '500 25px "Signika", system-ui, sans-serif';
  let y = 766;
  const maxTextW = W - 200;

  for (const para of opts.paragraphs) {
    const lines = wrapLines(ctx, para, maxTextW);
    for (const ln of lines) {
      ctx.fillText(ln, 100, y);
      y += 37;
    }
    y += 16;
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
  const snapshotUrl = useGameStore((s) => s.cardSnapshotDataUrl);
  const recipientName = useGameStore((s) => s.recipientName);
  const setRecipientName = useGameStore((s) => s.setRecipientName);
  const enterSandboxMode = useGameStore((s) => s.enterSandboxMode);

  const [variantIdx, setVariantIdx] = useState(() =>
    Math.floor(Math.random() * CARD_TEMPLATES.length)
  );
  const [downloading, setDownloading] = useState(false);

  if (!open) return null;

  const choices = {
    snowfield: zoneBranches.snowfield,
    mageCorner: zoneBranches.mageCorner,
    finale: finaleMethod,
  };
  const paragraphs = buildCardParagraphs(choices, variantIdx);
  const displayRecipient = recipientName.trim() || 'Bạn';

  const handleDownload = async () => {
    setDownloading(true);
    playGiftOpenSfx();
    await exportNight24CardPng({
      snapshotUrl,
      recipient: displayRecipient,
      paragraphs,
    });
    setDownloading(false);
  };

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

        <div className="overflow-y-auto px-1">
          <div className="overflow-hidden rounded-lg border border-[var(--ht-vellum-line)] bg-[#140d09]">
            {snapshotUrl ? (
              <img
                src={snapshotUrl}
                alt="Thị trấn Giáng Sinh của bạn"
                className="aspect-[16/9] w-full object-cover"
              />
            ) : (
              <div className="flex aspect-[16/9] w-full items-center justify-center text-xs text-[var(--ht-ink-muted-light)]">
                Thị trấn tuyết đêm 24 đã sáng đèn
              </div>
            )}
          </div>

          <div className="mt-3 flex items-center justify-between gap-2 px-0.5">
            <p className="text-xs font-semibold text-[var(--ht-ink-muted-dark)]">
              Gửi <span className="font-bold text-[var(--ht-ink-dark)]">{displayRecipient}</span>,
            </p>
            <button
              type="button"
              onClick={() => {
                playToyClackSfx();
                setVariantIdx((v) => (v + 1) % CARD_TEMPLATES.length);
              }}
              className="ht-btn-vellum px-2.5 py-0.5 text-[11px] font-semibold"
            >
              Đổi lời chúc ({variantIdx + 1}/{CARD_TEMPLATES.length})
            </button>
          </div>

          <div className="ht-well mt-2 space-y-2 px-3.5 py-2.5 text-xs sm:text-sm leading-relaxed">
            {paragraphs.map((p, idx) => (
              <p key={idx}>{p}</p>
            ))}
          </div>

          <div className="mt-3">
            <input
              type="text"
              value={recipientName}
              maxLength={32}
              onChange={(e) => setRecipientName(e.target.value)}
              placeholder="Ghi tên người nhận lên thiệp"
              className="ht-input w-full px-3 py-1.5 text-xs outline-none"
            />
          </div>

          <div className="ui-divider-brown my-3" />

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <button
              type="button"
              disabled={downloading}
              onClick={handleDownload}
              className="ui-btn-red px-3 py-2 text-xs"
            >
              {downloading ? 'Đang lưu thiệp...' : 'Lưu lại thiệp'}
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
