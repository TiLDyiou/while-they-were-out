import { useGameStore } from '../../stores/useGameStore';
import { playTreeLightSfx } from '../../utils/soundEffects';

export function TitleOverlay() {
  const gameMode = useGameStore((s) => s.gameMode);
  const isSharedView = useGameStore((s) => s.isSharedView);
  const recipientName = useGameStore((s) => s.recipientName);
  const startGame = useGameStore((s) => s.startGame);
  const openSharedScene = useGameStore((s) => s.openSharedScene);

  if (gameMode !== 'title') return null;

  return (
    <div
      className="pointer-events-none fixed inset-0 z-40 flex flex-col justify-end bg-gradient-to-t from-[#120b07]/38 via-transparent to-transparent p-5 sm:p-7 select-none"
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="mx-auto pointer-events-auto flex flex-wrap items-center justify-center gap-3 pb-2">
        {isSharedView ? (
          <>
            <button
              type="button"
              onClick={() => {
                playTreeLightSfx();
                openSharedScene();
              }}
              className="ui-btn-red px-8 py-2.5 text-sm sm:text-base tracking-wide shadow-2xl"
            >
              {recipientName ? `Mở thiệp thị trấn của ${recipientName}` : 'Mở thiệp thị trấn'}
            </button>
            <button
              type="button"
              onClick={() => {
                playTreeLightSfx();
                startGame();
              }}
              className="ui-btn-wood px-6 py-2.5 text-sm tracking-wide shadow-xl"
            >
              Tự chơi từ đầu
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={() => {
              playTreeLightSfx();
              startGame();
            }}
            className="ui-btn-red px-10 py-2.5 text-base tracking-wide shadow-2xl"
          >
            Vào thị trấn
          </button>
        )}
      </div>
    </div>
  );
}
