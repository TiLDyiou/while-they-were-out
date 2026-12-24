import { useEffect } from 'react';
import { useGameStore, type MissionGuideId } from '../../stores/useGameStore';
import { playToyClackSfx } from '../../utils/soundEffects';

interface GuideContent {
  title: string;
  goal: string;
  steps: readonly string[];
  cta: string;
}

const GUIDES: Record<MissionGuideId, GuideContent> = {
  rail: {
    title: 'Sắp Xếp Đường Ray',
    goal: 'Vẽ vòng ray theo lối tuyết quanh xóm nhà từ Đông Ga Nam về Tây Ga Nam, không lát đè lên đường phố hay Quảng Trường.',
    steps: [
      'Space / Shift: bay lên xuống · WASD: di chuyển',
      'Giữ chuột trái / F: vẽ đường ray ngay dưới xe tuần lộc',
      'U: hoàn tác đoạn ray vừa vẽ hoặc bay lên ô cũ rồi bấm U để cắt về đó',
      'R: xóa hết vẽ lại từ đầu · H: hiện đường gợi ý 2 giây, tối đa 2 lần',
    ],
    cta: 'Bắt đầu',
  },
  boss: {
    title: 'Lấy Lại 5 Hộp Quà',
    goal: 'Ôm 5 hộp quà phát sáng về Vòng An Toàn xanh chỗ Hiệp Sĩ.',
    steps: [
      'Bấm chuột trái / F: ném cầu tuyết nhỏ đánh lạc hướng',
      'Giữ chuột trái / F: nén cầu tuyết lớn hất văng lính gác',
      'Rời vòng xanh chỉ ném tối đa 7 cầu tuyết · Về vòng xanh chỗ Hiệp Sĩ để hồi đầy',
      'Né tầm nhìn đỏ và đạn tuyết · Mất 5 tim sẽ chơi lại',
    ],
    cta: 'Bắt đầu',
  },
  sleigh: {
    title: 'Giao Quà Hỏa Tốc',
    goal: 'Thả đủ 10 hộp quà vào 10 vòng vàng trước cửa nhà trong 90 giây.',
    steps: [
      'Space / Shift: bay lên xuống · WASD: di chuyển',
      'Chuột trái / F: thả quà khi vòng ngắm chuyển xanh',
      'Né cầu tuyết từ dưới phố · Trúng 5 lần sẽ giao lại',
    ],
    cta: 'Cất cánh',
  },
};

export function MissionGuideModal() {
  const missionGuide = useGameStore((s) => s.missionGuide);
  const setMissionGuide = useGameStore((s) => s.setMissionGuide);

  useEffect(() => {
    if (!missionGuide) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Enter' || e.code === 'Space' || e.code === 'Escape') {
        e.preventDefault();
        playToyClackSfx();
        setMissionGuide(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [missionGuide, setMissionGuide]);

  if (!missionGuide) return null;

  const content = GUIDES[missionGuide];

  return (
    <div
      className="ht-modal-scrim fixed inset-0 z-50 flex items-center justify-center p-4 pt-10 select-none"
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="relative flex w-full max-w-md flex-col ui-panel-parchment px-5 pt-8 pb-4">
        <div className="ui-banner-ribbon absolute -top-9 left-1/2 -translate-x-1/2 px-10 pt-2 pb-4 whitespace-nowrap">
          <h2 className="font-display text-sm sm:text-base font-bold">{content.title}</h2>
        </div>

        <p className="text-xs sm:text-sm font-bold leading-relaxed text-[var(--ht-berry)]">
          {content.goal}
        </p>

        <div className="ui-divider-brown my-2.5" />

        <ul className="space-y-2 text-xs leading-relaxed font-medium text-[var(--ht-ink-dark)]">
          {content.steps.map((step, i) => (
            <li key={i} className="flex gap-2">
              <span className="font-bold text-[var(--ht-ink-muted-dark)]">•</span>
              <span>{step}</span>
            </li>
          ))}
        </ul>

        <div className="mt-4 flex justify-center">
          <button
            type="button"
            onClick={() => {
              playToyClackSfx();
              setMissionGuide(null);
            }}
            className="ui-btn-red px-6 py-1.5 text-xs sm:text-sm"
          >
            {content.cta}
          </button>
        </div>
      </div>
    </div>
  );
}
