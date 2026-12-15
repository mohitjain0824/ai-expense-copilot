import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { API_URL } from './api-url';
import { App } from './app';
import { routes } from './app.routes';
import { passcodeInterceptor } from './passcode.interceptor';

describe('App', () => {
  beforeEach(() => {
    // An in-memory stand-in: newer Node versions shadow jsdom's localStorage with their own.
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
      removeItem: (key: string) => void store.delete(key),
    });
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideRouter(routes),
        provideHttpClient(withInterceptors([passcodeInterceptor])),
        provideHttpClientTesting(),
      ],
    });
  });

  afterEach(() => vi.unstubAllGlobals());

  async function render() {
    const fixture = TestBed.createComponent(App);
    await TestBed.inject(Router).navigateByUrl('/');
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    return { fixture, element, http: TestBed.inject(HttpTestingController) };
  }

  async function enterPasscode(passcode: string) {
    const view = await render();
    const input = view.element.querySelector('input')!;
    input.value = passcode;
    input.dispatchEvent(new Event('input'));
    view.element.querySelector('form')!.dispatchEvent(new Event('submit'));
    await view.fixture.whenStable();
    return view;
  }

  it('asks for the passcode when none is stored', async () => {
    const { element, http } = await render();
    expect(element.textContent).toContain('Enter passcode');
    http.expectNone(`${API_URL}/api/ping`);
  });

  it('stores the passcode, sends it, and opens the dashboard with the nav', async () => {
    const { element, http } = await enterPasscode('test-passcode');
    expect(localStorage.getItem('pilot-passcode')).toBe('test-passcode');

    const months = http.expectOne(`${API_URL}/api/months`);
    expect(months.request.headers.get('x-pilot-passcode')).toBe('test-passcode');
    expect(element.querySelector('h1')!.textContent).toBe('Dashboard');
    const links = Array.from(element.querySelectorAll('nav a'), (a) => a.textContent?.trim());
    expect(links).toEqual(['Dashboard', 'Transactions', 'Upload', 'Chat']);
  });

  it('does not ask again once the passcode is stored', async () => {
    localStorage.setItem('pilot-passcode', 'test-passcode');
    const { element } = await render();
    expect(element.querySelector('input')).toBeNull();
  });

  it('goes back to the passcode screen on a 401', async () => {
    const { fixture, element, http } = await enterPasscode('wrong');
    http
      .expectOne(`${API_URL}/api/months`)
      .flush(null, { status: 401, statusText: 'Unauthorized' });
    await fixture.whenStable();

    expect(element.textContent).toContain('Wrong passcode');
    expect(localStorage.getItem('pilot-passcode')).toBeNull();
  });

  it('says so on the passcode screen after too many wrong guesses', async () => {
    const { fixture, element, http } = await enterPasscode('wrong');
    http
      .expectOne(`${API_URL}/api/months`)
      .flush(
        { error: 'Too many wrong passcodes.', lockedOut: true },
        { status: 429, statusText: 'Too Many Requests' },
      );
    await fixture.whenStable();

    expect(element.textContent).toContain('Too many wrong passcodes.');
  });

  it('keeps the passcode and offers a retry when the API is unreachable', async () => {
    const { fixture, element, http } = await enterPasscode('test-passcode');
    http.expectOne(`${API_URL}/api/months`).error(new ProgressEvent('error'));
    await fixture.whenStable();

    expect(element.textContent).toContain('Could not load the dashboard');
    expect(element.textContent).toContain('Retry');
    expect(localStorage.getItem('pilot-passcode')).toBe('test-passcode');
  });
});
