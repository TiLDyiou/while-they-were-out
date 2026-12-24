import { useEffect, useRef, useState } from 'react';
import { AUTHOR_CONFIG } from '../../config/greetings';
import { PET_INFO } from '../../config/world';
import { useGameStore } from '../../stores/useGameStore';
import { sendAuthorMessage, type AuthorChatMessage } from '../../utils/authorChatApi';

export function AuthorChatModal() {
  const open = useGameStore((s) => s.authorChatOpen);
  const setOpen = useGameStore((s) => s.setAuthorChatOpen);
  const giftsCount = useGameStore((s) => s.giftsCount);
  const litTreesCount = useGameStore((s) => s.litTreesCount);
  const snowballHits = useGameStore((s) => s.snowballHits);
  const trainHits = useGameStore((s) => s.trainHits);
  const companionSpecies = useGameStore((s) => s.companionSpecies);
  const townPowerOn = useGameStore((s) => s.townPowerOn);
  const zonesDone = useGameStore((s) => s.zonesDone);
  const finaleUnlocked = useGameStore((s) => s.finaleUnlocked);

  const [messages, setMessages] = useState<AuthorChatMessage[]>(() =>
    AUTHOR_CONFIG.greetingMessages.map((content) => ({
      role: 'assistant',
      content,
    }))
  );
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    window.setTimeout(() => inputRef.current?.focus(), 60);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, setOpen]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  if (!open) return null;

  const submitText = async (raw: string) => {
    const text = raw.trim().slice(0, 200);
    if (!text || loading) return;
    const nextHistory: AuthorChatMessage[] = [...messages, { role: 'user', content: text }];
    setMessages(nextHistory);
    setInput('');
    setError(null);
    setLoading(true);

    const res = await sendAuthorMessage(nextHistory, {
      giftsCount,
      litTreesCount,
      snowballHits,
      trainHits,
      companionLabel: PET_INFO[companionSpecies].label,
      characterLabel: '',
      townPowerOn,
      railDone: zonesDone.railPond,
      snowfieldDone: zonesDone.snowfield,
      finaleUnlocked,
    });

    if (res.ok) {
      // Double/triple text: drop each bubble in with a short typing pause
      for (let i = 0; i < res.replies.length; i++) {
        if (i > 0) await new Promise((r) => window.setTimeout(r, 450 + res.replies[i].length * 18));
        if (!mountedRef.current) return;
        const content = res.replies[i];
        setMessages((prev) => [...prev, { role: 'assistant', content }]);
      }
    } else {
      setError(res.error);
    }
    setLoading(false);
  };

  return (
    <div
      className="pointer-events-none fixed inset-0 z-45 flex items-end justify-center p-3 sm:items-center sm:justify-end sm:p-6"
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="pointer-events-auto relative flex h-[68vh] max-h-[520px] w-full max-w-sm flex-col ui-panel-parchment px-3 pt-7 pb-3">
        <div className="ui-banner-ribbon absolute -top-8 left-1/2 -translate-x-1/2 flex items-center justify-center px-8 pt-2 pb-3.5 whitespace-nowrap">
          <span className="font-display text-sm font-bold">{AUTHOR_CONFIG.name}</span>
        </div>

        <button
          type="button"
          onClick={() => setOpen(false)}
          className="ui-btn-close absolute -top-3 -right-2 z-10"
          aria-label="Đóng khung chat"
        >
          <span className="sr-only">×</span>
        </button>

        <div className="mb-1 text-center text-[11px] font-medium text-[var(--ht-ink-muted-dark)]">
          {AUTHOR_CONFIG.role}
        </div>
        <div className="ui-divider-brown mb-1" />

        {/* Messages — flat inset surfaces (zero nested 9-slice cards) */}
        <div className="flex-1 space-y-2 overflow-y-auto px-1 py-2 text-xs leading-relaxed">
          {messages.map((m, i) => (
            <div
              key={i}
              className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
            >
              <div
                className={`max-w-[85%] px-3 py-2 ${
                  m.role === 'user' ? 'ht-well-dark' : 'ht-well'
                }`}
              >
                {m.content}
              </div>
            </div>
          ))}
          {loading && (
            <div className="flex justify-start">
              <div className="ht-well px-3 py-1.5 text-[var(--ht-ink-muted-dark)]">Đang gõ...</div>
            </div>
          )}
          {error && !loading && (
            <div className="px-1 text-center text-[11px] text-[#9b2c2c]">{error}</div>
          )}
          <div ref={endRef} />
        </div>

        {/* Input */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submitText(input);
          }}
          className="flex items-center gap-2 px-1 pt-2"
        >
          <input
            ref={inputRef}
            type="text"
            value={input}
            maxLength={200}
            onChange={(e) => setInput(e.target.value.slice(0, 200))}
            placeholder={`Nhắn gì đó với ${AUTHOR_CONFIG.name}...`}
            className="ht-input flex-1 px-2.5 py-1.5 text-xs outline-none"
          />
          <button
            type="submit"
            disabled={loading || !input.trim()}
            className="ui-btn-red px-3 py-1 text-xs"
          >
            Gửi
          </button>
        </form>
      </div>
    </div>
  );
}
