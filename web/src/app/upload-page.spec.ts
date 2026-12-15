import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { API_URL } from './api-url';
import { Statement } from './statement';
import { UploadPage } from './upload-page';

const statement: Statement = {
  _id: '1',
  fileName: 'oct.pdf',
  bank: 'Kaveri Bank',
  accountType: 'savings',
  accountLast4: '4821',
  periodFrom: '2026-10-01',
  periodTo: '2026-10-31',
  reconciled: true,
  differencePaise: 0,
  rowCount: 28,
  duplicateCount: 0,
};

describe('UploadPage', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
    });
  });

  async function render(statements: Statement[] = []) {
    const fixture = TestBed.createComponent(UploadPage);
    const http = TestBed.inject(HttpTestingController);
    http.expectOne(`${API_URL}/api/statements`).flush(statements);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    return { fixture, element, http };
  }

  function drop(element: HTMLElement) {
    const event = new Event('drop', { cancelable: true });
    const files = [new File(['%PDF'], 'oct.pdf', { type: 'application/pdf' })];
    Object.defineProperty(event, 'dataTransfer', { value: { files } });
    element.querySelector('.drop')!.dispatchEvent(event);
  }

  it('uploads a dropped file, shows a spinner, then the result', async () => {
    const { fixture, element, http } = await render();

    drop(element);
    await fixture.whenStable();
    expect(element.textContent).toContain('Reading your statement...');

    const post = http.expectOne({ method: 'POST', url: `${API_URL}/api/statements` });
    expect((post.request.body as FormData).get('file')).toBeInstanceOf(File);
    post.flush(statement);
    http.expectOne(`${API_URL}/api/statements`).flush([statement]);
    await fixture.whenStable();

    const card = element.querySelector('.result')!.textContent;
    expect(card).toContain('Kaveri Bank');
    expect(card).toContain('1 Oct 2026 to 31 Oct 2026');
    expect(card).toContain('28 rows');
    expect(card).toContain('Reconciled');
    expect(element.querySelectorAll('li')).toHaveLength(1);
  });

  it('flags a statement that does not reconcile', async () => {
    const { element } = await render([
      { ...statement, reconciled: false, differencePaise: 120000 },
    ]);
    expect(element.textContent).toContain('Not reconciled');
  });

  it('shows the reason an upload was refused', async () => {
    const { fixture, element, http } = await render();

    drop(element);
    http
      .expectOne({ method: 'POST', url: `${API_URL}/api/statements` })
      .flush({ error: 'Only PDF files are accepted.' }, { status: 400, statusText: 'Bad Request' });
    await fixture.whenStable();

    expect(element.textContent).toContain('Only PDF files are accepted.');
  });

  it('deletes data only after the dialog is confirmed', async () => {
    const { fixture, element, http } = await render([statement]);
    const click = async (label: string) => {
      const buttons = Array.from(document.querySelectorAll('button'));
      buttons.find((button) => button.textContent?.trim() === label)!.click();
      await fixture.whenStable();
    };
    document.body.appendChild(element);

    await click('Reset data');
    await click('Cancel');
    http.expectNone(`${API_URL}/api/data`);

    await click('Reset data');
    await click('Delete everything');
    await vi.waitFor(() => http.expectOne(`${API_URL}/api/data`).flush({ ok: true }));
    http.expectOne(`${API_URL}/api/statements`).flush([]);
    await fixture.whenStable();

    expect(element.textContent).toContain('Nothing uploaded yet.');
    element.remove();
  });
});
