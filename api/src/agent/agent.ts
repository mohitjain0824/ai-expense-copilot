import { readFileSync } from 'node:fs';
import type {
  ChatCompletionMessageFunctionToolCall,
  ChatCompletionMessageParam,
} from 'openai/resources/chat/completions';
import { getAzureClient } from '../ai/client.js';
import { runTool, toolDefinitions } from './tools.js';

/** Rounds of tool calls before the model has to answer with what it has. */
export const MAX_ROUNDS = 5;

const systemPrompt = readFileSync(new URL('./prompts/system.md', import.meta.url), 'utf8');

/** The server may run in UTC, so the date is taken in India. */
export const todayInIndia = (now = new Date()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(now);

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export type AgentEvent =
  | { event: 'tool_start'; data: { name: string; args: unknown } }
  | { event: 'tool_end'; data: { name: string } }
  | { event: 'token'; data: { text: string } };

interface Options {
  messages: ChatMessage[];
  deployment: string;
  emit: (event: AgentEvent) => void;
  signal?: AbortSignal;
}

function parseArgs(json: string): unknown {
  try {
    return JSON.parse(json || '{}');
  } catch {
    return null;
  }
}

/**
 * Every call is streamed: a reply without tool calls is the final answer, and its text has
 * already gone out token by token.
 */
export async function runAgent({ messages, deployment, emit, signal }: Options): Promise<void> {
  const history: ChatCompletionMessageParam[] = [
    { role: 'system', content: systemPrompt.replace('{{today}}', todayInIndia()) },
    ...messages,
  ];

  for (let round = 0; round <= MAX_ROUNDS; round++) {
    const stream = await getAzureClient().chat.completions.create(
      {
        model: deployment,
        messages: history,
        tools: toolDefinitions,
        tool_choice: round < MAX_ROUNDS ? 'auto' : 'none',
        stream: true,
      },
      { signal },
    );

    let content = '';
    const calls: ChatCompletionMessageFunctionToolCall[] = [];
    for await (const chunk of stream) {
      // Azure sends some chunks, such as content filter results, with no choices.
      const delta = chunk.choices[0]?.delta;
      if (delta?.content) {
        content += delta.content;
        emit({ event: 'token', data: { text: delta.content } });
      }
      // A tool call arrives in pieces: the id and name first, then the arguments.
      for (const part of delta?.tool_calls ?? []) {
        const call = (calls[part.index] ??= {
          id: '',
          type: 'function',
          function: { name: '', arguments: '' },
        });
        call.id ||= part.id ?? '';
        call.function.name ||= part.function?.name ?? '';
        call.function.arguments += part.function?.arguments ?? '';
      }
    }

    if (!calls.length) {
      if (!content) throw new Error('The model returned an empty answer.');
      return;
    }

    history.push({ role: 'assistant', content: content || null, tool_calls: calls });
    for (const call of calls) {
      const { name } = call.function;
      const args = parseArgs(call.function.arguments);
      emit({ event: 'tool_start', data: { name, args } });
      const result = await runTool(name, args);
      emit({ event: 'tool_end', data: { name } });
      history.push({ role: 'tool', tool_call_id: call.id, content: JSON.stringify(result) });
    }
  }
  throw new Error(`No answer after ${MAX_ROUNDS} rounds of tool calls.`);
}
