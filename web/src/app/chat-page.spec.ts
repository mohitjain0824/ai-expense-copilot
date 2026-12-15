import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { API_URL } from './api-url';
import { ChatPage } from './chat-page';
import { PasscodeService } from './passcode.service';

/** A response whose body arrives in the given pieces. */
const streamed = (...pieces: string[]) =>
  new Response(
    new ReadableStream({
      start(controller) {
        for (const piece of pieces) controller.enqueue(new TextEncoder().encode(piece));
        controller.close();
      },
    }),
  );

const sse = (event: string, data: object) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;

describe('ChatPage', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    const store = new Map([['pilot-passcode', 'test-passcode']]);
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
      removeItem: (key: string) => void store.delete(key),
    });
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
  });

  afterEach(() => vi.unstubAllGlobals());

  async function render() {
    const fixture = TestBed.createComponent(ChatPage);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    const click = (label: string) =>
      Array.from(element.querySelectorAll('button'))
        .find((b) => b.textContent?.trim() === label)!
        .click();
    return { fixture, element, click };
  }

  const settle = async (check: () => void) => vi.waitFor(check, { timeout: 2000 });

  it('offers the four suggested questions', async () => {
    const { element } = await render();
    const chips = Array.from(element.querySelectorAll('.suggestions button'), (b) =>
      b.textContent?.trim(),
    );
    expect(chips).toEqual([
      'How much did I spend on food in November?',
      'Compare October and November',
      'Top 5 merchants in November',
      'Show my Swiggy orders in November',
    ]);
  });

  it('shows the tool chip and renders the streamed markdown', async () => {
    const events =
      sse('tool_start', { name: 'getSpendSummary', args: { month: '2026-11' } }) +
      sse('tool_end', { name: 'getSpendSummary' }) +
      sse('token', { text: 'Food: **Rs 14' }) +
      sse('token', { text: ',767**' }) +
      sse('done', {});
    // Cut in awkward places, as the network may.
    fetchMock.mockResolvedValue(streamed(events.slice(0, 20), events.slice(20, 150), events.slice(150)));
    const { element, click } = await render();

    click('How much did I spend on food in November?');

    await settle(() =>
      expect(element.querySelector('.markdown strong')?.textContent).toBe('Rs 14,767'),
    );
    expect(element.querySelector('.tool')!.textContent!.replace(/\s+/g, ' ').trim()).toBe(
      'Ran getSpendSummary (2026-11)',
    );
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe(`${API_URL}/api/chat`);
    expect(init.headers['x-pilot-passcode']).toBe('test-passcode');
    expect(JSON.parse(init.body)).toEqual({
      messages: [{ role: 'user', content: 'How much did I spend on food in November?' }],
    });
  });

  it('sends the earlier turns with a typed question', async () => {
    fetchMock.mockImplementation(async () =>
      streamed(sse('token', { text: 'Answer.' }) + sse('done', {})),
    );
    const { fixture, element, click } = await render();
    click('Compare October and November');
    await settle(() => expect(element.textContent).toContain('Answer.'));
    await fixture.whenStable();

    const input = element.querySelector('input')!;
    input.value = 'And food?';
    element.querySelector('form')!.dispatchEvent(new Event('submit'));

    expect(input.value).toBe('');
    expect(JSON.parse(fetchMock.mock.calls[1]![1].body).messages).toEqual([
      { role: 'user', content: 'Compare October and November' },
      { role: 'assistant', content: 'Answer.' },
      { role: 'user', content: 'And food?' },
    ]);
  });

  it('never loads images, links or raw HTML from an answer', async () => {
    const text =
      '![x](http://evil.example/a.png) [click](http://evil.example) <img src="http://evil.example/b">';
    fetchMock.mockResolvedValue(streamed(sse('token', { text }) + sse('done', {})));
    const { element, click } = await render();

    click('Top 5 merchants in November');

    await settle(() => expect(element.querySelector('.markdown')).not.toBeNull());
    expect(element.querySelector('.markdown :is(img, a)')).toBeNull();
    expect(element.querySelector('.markdown')!.textContent).toContain('click');
  });

  it('shows an error the stream reports, and one for a stream that stops short', async () => {
    fetchMock.mockResolvedValueOnce(streamed(sse('error', { message: 'Try again later.' })));
    fetchMock.mockResolvedValueOnce(streamed(sse('token', { text: 'You sp' })));
    const { fixture, element, click } = await render();

    click('Compare October and November');
    await settle(() => expect(element.textContent).toContain('Try again later.'));
    await fixture.whenStable();
    click('Compare October and November');
    await settle(() => expect(element.textContent).toContain('The answer was cut off.'));
  });

  it('drops the passcode on a 401', async () => {
    fetchMock.mockResolvedValue(new Response('{"error":"Wrong passcode."}', { status: 401 }));
    const { click } = await render();

    click('Top 5 merchants in November');

    await settle(() => expect(TestBed.inject(PasscodeService).passcode()).toBe(''));
  });
});
