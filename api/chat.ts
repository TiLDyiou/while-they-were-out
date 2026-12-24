import { handleChatRequest, type ChatRequestPayload } from './_llmChatHandler.js';

export const config = {
  maxDuration: 60,
};

interface ApiRequest {
  method?: string;
  body?: ChatRequestPayload | string;
  headers?: Record<string, string | string[] | undefined>;
  socket?: { remoteAddress?: string };
}

interface ApiResponse {
  status: (code: number) => ApiResponse;
  json: (data: Record<string, unknown>) => void;
  setHeader: (name: string, value: string) => void;
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'METHOD_NOT_ALLOWED' });
    return;
  }

  let payload: ChatRequestPayload | undefined;
  if (typeof req.body === 'string') {
    try {
      payload = JSON.parse(req.body) as ChatRequestPayload;
    } catch {
      res.status(400).json({ error: 'INVALID_JSON' });
      return;
    }
  } else {
    payload = req.body;
  }

  const env =
    (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
  const fwd = req.headers?.['x-forwarded-for'];
  const clientKey =
    (Array.isArray(fwd) ? fwd[0] : fwd)?.split(',')[0]?.trim() ||
    req.socket?.remoteAddress ||
    'anon';
  const result = await handleChatRequest(payload, env, clientKey);
  res.status(result.status).json(result.body);
}
