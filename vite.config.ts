import type { IncomingMessage, ServerResponse } from 'node:http';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { handleChatRequest, type ChatRequestPayload } from './server/llmChatHandler.ts';

function createChatMiddleware(mode: string) {
  return (req: IncomingMessage, res: ServerResponse) => {
    if (req.method !== 'POST') {
      res.statusCode = 405;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ error: 'METHOD_NOT_ALLOWED' }));
      return;
    }

    const chunks: Buffer[] = [];
    let total = 0;
    let aborted = false;

    req.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total > 16384) {
        aborted = true;
        res.statusCode = 413;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.end(JSON.stringify({ error: 'PAYLOAD_TOO_LARGE' }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', async () => {
      if (aborted) return;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      let payload: ChatRequestPayload | undefined;
      try {
        payload = JSON.parse(Buffer.concat(chunks).toString('utf8')) as ChatRequestPayload;
      } catch {
        res.statusCode = 400;
        res.end(JSON.stringify({ error: 'INVALID_JSON' }));
        return;
      }

      const env = { ...process.env, ...loadEnv(mode, process.cwd(), '') };
      const result = await handleChatRequest(payload, env, req.socket.remoteAddress ?? 'anon');
      res.statusCode = result.status;
      res.end(JSON.stringify(result.body));
    });
  };
}

function localLlmProxyPlugin(mode: string): Plugin {
  const middleware = createChatMiddleware(mode);
  return {
    name: 'local-llm-proxy',
    configureServer(server) {
      server.middlewares.use('/api/chat', middleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use('/api/chat', middleware);
    },
  };
}

export default defineConfig(({ mode }) => ({
  plugins: [react(), tailwindcss(), localLlmProxyPlugin(mode)],
}));
