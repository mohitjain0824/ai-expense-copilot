import { API_URL } from './api-url';

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export type ChatEvent =
  | { event: 'tool_start'; data: { name: string; args: unknown } }
  | { event: 'tool_end'; data: { name: string } }
  | { event: 'token'; data: { text: string } }
  | { event: 'error'; data: { message: string } }
  | { event: 'done'; data: object };

export class ChatHttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/**
 * Posts the conversation and yields the server-sent events as they arrive. It uses fetch
 * because EventSource cannot POST and HttpClient does not hand over a body in pieces, so
 * the passcode is added here and not by the interceptor.
 */
export async function* streamChat(
  messages: ChatMessage[],
  passcode: string,
  signal: AbortSignal,
): AsyncGenerator<ChatEvent> {
  const response = await fetch(`${API_URL}/api/chat`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-pilot-passcode': passcode },
    body: JSON.stringify({ messages }),
    signal,
  });
  if (!response.ok || !response.body) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new ChatHttpError(response.status, body?.error ?? 'Could not reach the assistant.');
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return;
    // A network chunk can end part way through an event, or even through a character.
    buffer += decoder.decode(value, { stream: true });
    const blocks = buffer.split('\n\n');
    buffer = blocks.pop()!;
    for (const block of blocks) {
      const [, event, data] = /^event: (\w+)\ndata: (.*)$/.exec(block) ?? [];
      if (event && data) yield { event, data: JSON.parse(data) } as ChatEvent;
    }
  }
}
