export interface AuthorChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface AuthorChatContext {
  giftsCount: number;
  litTreesCount: number;
  snowballHits: number;
  trainHits: number;
  companionLabel?: string;
  characterLabel?: string;
  townPowerOn?: boolean;
  railDone?: boolean;
  snowfieldDone?: boolean;
  finaleUnlocked?: boolean;
}

export type AuthorChatReply =
  | { ok: true; replies: string[] }
  | { ok: false; error: string };

const CHAT_ENDPOINT =
  (import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env
    ?.VITE_CHAT_API_URL || '/api/chat';

export async function sendAuthorMessage(
  messages: AuthorChatMessage[],
  context: AuthorChatContext
): Promise<AuthorChatReply> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 25000);

  try {
    const res = await fetch(CHAT_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages, context }),
      signal: controller.signal,
    });
    const data = (await res.json().catch(() => ({}))) as {
      replies?: unknown;
      reply?: string;
      error?: string;
    };
    if (res.ok) {
      const list = Array.isArray(data.replies)
        ? data.replies
            .filter((item): item is string => typeof item === 'string')
            .map((s) => s.trim())
            .filter(Boolean)
        : typeof data.reply === 'string' && data.reply.trim()
          ? [data.reply.trim()]
          : [];
      if (list.length > 0) {
        return { ok: true, replies: list };
      }
    }
    return {
      ok: false,
      error:
        data.error === 'RATE_LIMITED'
          ? 'Bạn nhắn nhanh quá, đợi mình uống miếng ca cao rồi nhắn tiếp nha'
          : data.error === 'LLM_NOT_CONFIGURED'
          ? 'tildy vibe code cả thị trấn mà quên cắm dây cho cái não AI, giờ ổng chỉ biết ngồi uống ca cao thôi'
          : 'Kết nối AI đang bận xíu, bạn bấm gửi lại thử nha',
    };
  } catch {
    return {
      ok: false,
      error: 'Không kết nối được tới AI lúc này, bạn bấm gửi lại thử nha',
    };
  } finally {
    window.clearTimeout(timer);
  }
}
