import {
  afterRenderEffect,
  Component,
  DestroyRef,
  ElementRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { ChatEvent, ChatHttpError, ChatMessage, streamChat } from './chat-stream';
import { MarkdownPipe } from './markdown';
import { PasscodeService } from './passcode.service';

interface ToolCall {
  name: string;
  detail: string;
  running: boolean;
}

interface Message extends ChatMessage {
  tools: ToolCall[];
  error: string;
}

/** The arguments worth showing on a chip, e.g. "2026-10, 2026-11". */
function describe(args: unknown): string {
  const values = (args ?? {}) as Record<string, unknown>;
  return ['month', 'monthA', 'monthB', 'category', 'merchant']
    .map((key) => values[key])
    .filter(Boolean)
    .join(', ');
}

/** The API refuses longer conversations than this, and the model needs only the latest turns. */
const HISTORY_LIMIT = 20;

@Component({
  selector: 'app-chat-page',
  imports: [MarkdownPipe, MatButtonModule, MatFormFieldModule, MatInputModule],
  template: `
    <h1>Chat</h1>

    <div class="messages" role="log">
      @for (m of messages(); track $index) {
        <div class="message" [class.user]="m.role === 'user'">
          @for (t of m.tools; track $index) {
            <span class="tool">
              {{ t.running ? 'Running' : 'Ran' }} {{ t.name }}
              @if (t.detail) {
                ({{ t.detail }})
              }
            </span>
          }
          @if (m.role === 'user') {
            <p>{{ m.content }}</p>
          } @else if (m.content) {
            <div class="markdown" [innerHTML]="m.content | markdown"></div>
          } @else if (busy() && $last) {
            <p class="hint">Thinking…</p>
          }
          @if (m.error) {
            <p class="error" role="alert">{{ m.error }}</p>
          }
        </div>
      } @empty {
        <p class="hint">Ask about your spending. Answers come from your uploaded statements.</p>
      }
    </div>

    <div class="suggestions">
      @for (s of suggestions; track s) {
        <button mat-stroked-button type="button" [disabled]="busy()" (click)="send(s)">
          {{ s }}
        </button>
      }
    </div>

    <form (submit)="$event.preventDefault(); submit(box)">
      <mat-form-field subscriptSizing="dynamic">
        <mat-label>Your question</mat-label>
        <input matInput #box maxlength="1000" autocomplete="off" />
      </mat-form-field>
      <button mat-flat-button type="submit" [disabled]="busy()">Send</button>
    </form>
    <div #end></div>
  `,
  styles: `
    h1 {
      margin: 0 0 16px;
      font-size: 24px;
    }
    .messages {
      display: flex;
      flex-direction: column;
      gap: 12px;
      margin-bottom: 16px;
    }
    .message {
      align-self: flex-start;
      max-width: 100%;
      overflow-x: auto;
    }
    .message.user {
      align-self: flex-end;
      padding: 0 16px;
      border-radius: 16px;
      background: var(--mat-sys-primary-container);
    }
    .tool {
      display: inline-block;
      margin: 0 6px 6px 0;
      padding: 2px 10px;
      border-radius: 12px;
      background: var(--mat-sys-surface-container-highest);
      color: var(--mat-sys-on-surface-variant);
      font-size: 12px;
    }
    .markdown ::ng-deep :first-child {
      margin-top: 0;
    }
    .markdown ::ng-deep table {
      border-collapse: collapse;
    }
    .markdown ::ng-deep :is(th, td) {
      padding: 4px 10px;
      border: 1px solid var(--mat-sys-outline-variant);
    }
    .hint {
      color: var(--mat-sys-on-surface-variant);
    }
    .error {
      color: var(--mat-sys-error);
    }
    .suggestions {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin-bottom: 12px;
    }
    form {
      display: flex;
      align-items: center;
      gap: 8px;
    }
    mat-form-field {
      flex: 1;
    }
  `,
})
export class ChatPage {
  private readonly passcodes = inject(PasscodeService);
  private readonly end = viewChild.required<ElementRef<HTMLElement>>('end');
  private readonly abort = new AbortController();

  protected readonly messages = signal<Message[]>([]);
  protected readonly busy = signal(false);
  protected readonly suggestions = [
    'How much did I spend on food in November?',
    'Compare October and November',
    'Top 5 merchants in November',
    'Show my Swiggy orders in November',
  ];

  constructor() {
    inject(DestroyRef).onDestroy(() => this.abort.abort());
    // Keeps the newest text in view while it streams in.
    afterRenderEffect(() => {
      if (this.messages().length) this.end().nativeElement.scrollIntoView?.({ block: 'end' });
    });
  }

  protected submit(box: HTMLInputElement): void {
    // What was typed stays put while an earlier answer is still arriving.
    if (this.busy()) return;
    void this.send(box.value);
    box.value = '';
  }

  protected async send(text: string): Promise<void> {
    const question = text.trim();
    if (!question || this.busy()) return;
    this.busy.set(true);

    const history = [
      ...this.messages()
        // A question that was never answered would only confuse the model.
        .filter((m, i, all) => (m.role === 'user' ? all[i + 1]?.content : m.content))
        .map(({ role, content }) => ({ role, content: content.slice(0, 8000) })),
      { role: 'user' as const, content: question },
    ].slice(-HISTORY_LIMIT);

    this.messages.update((list) => [
      ...list,
      { role: 'user', content: question, tools: [], error: '' },
      { role: 'assistant', content: '', tools: [], error: '' },
    ]);

    try {
      let finished = false;
      for await (const event of streamChat(history, this.passcodes.passcode(), this.abort.signal)) {
        this.apply(event);
        finished ||= event.event === 'done' || event.event === 'error';
      }
      if (!finished) this.fail('The answer was cut off. Please try again.');
    } catch (error) {
      if (this.abort.signal.aborted) return;
      if (error instanceof ChatHttpError && error.status === 401) this.passcodes.reject();
      this.fail(
        error instanceof ChatHttpError ? error.message : 'Could not reach the assistant.',
      );
    } finally {
      this.busy.set(false);
    }
  }

  private apply({ event, data }: ChatEvent): void {
    if (event === 'token') {
      this.updateAnswer((m) => ({ ...m, content: m.content + data.text }));
    } else if (event === 'tool_start') {
      const call = { name: data.name, detail: describe(data.args), running: true };
      this.updateAnswer((m) => ({ ...m, tools: [...m.tools, call] }));
    } else if (event === 'tool_end') {
      // Tools run one at a time, so the one that ended is the one still running.
      this.updateAnswer((m) => ({ ...m, tools: m.tools.map((t) => ({ ...t, running: false })) }));
    } else if (event === 'error') {
      this.fail(data.message);
    }
  }

  private fail(error: string): void {
    this.updateAnswer((m) => ({ ...m, error }));
  }

  private updateAnswer(change: (answer: Message) => Message): void {
    this.messages.update((list) => [...list.slice(0, -1), change(list.at(-1)!)]);
  }
}
