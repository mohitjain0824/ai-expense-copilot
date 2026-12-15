import { Router } from 'express';
import { z } from 'zod';
import type { Config } from '../config.js';
import { isDbConnected } from '../db.js';
import { DAILY_LIMITS, takeDailyUse } from '../usage.js';
import { runAgent } from './agent.js';

const chatBody = z.object({
  messages: z
    .array(
      z.object({
        // No "system" or "tool": the client cannot rewrite the rules or fake a result.
        role: z.enum(['user', 'assistant']),
        content: z.string().min(1).max(8000),
      }),
    )
    .min(1)
    .max(40)
    .refine((messages) => messages.at(-1)?.role === 'user', 'The last message must be yours.'),
});

export function chatRoutes(config: Config): Router {
  const router = Router();

  router.post('/chat', async (req, res) => {
    const body = chatBody.safeParse(req.body);
    if (!body.success) {
      res.status(400).json({ error: body.error.issues[0]?.message ?? 'Bad request.' });
      return;
    }
    if (!isDbConnected()) {
      res.status(503).json({ error: 'The database is not connected.' });
      return;
    }
    if (!config.AZURE_OPENAI_CHAT_DEPLOYMENT) {
      res.status(503).json({ error: 'AZURE_OPENAI_CHAT_DEPLOYMENT is not set.' });
      return;
    }

    if (!(await takeDailyUse('chat'))) {
      res.status(429).json({
        error: `Daily limit reached: ${DAILY_LIMITS.chat} chat messages. Try again tomorrow.`,
      });
      return;
    }

    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache',
    });
    const send = (event: string, data: object) =>
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);

    // Stop spending tokens once the browser has gone.
    const abort = new AbortController();
    res.on('close', () => abort.abort());

    try {
      await runAgent({
        messages: body.data.messages,
        deployment: config.AZURE_OPENAI_CHAT_DEPLOYMENT,
        emit: ({ event, data }) => send(event, data),
        signal: abort.signal,
      });
      send('done', {});
    } catch (error) {
      if (!abort.signal.aborted) {
        console.error(error);
        send('error', { message: 'Could not finish the answer. Please try again.' });
      }
    }
    res.end();
  });

  return router;
}
