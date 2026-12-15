import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
  TestRequest,
} from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { API_URL } from './api-url';
import { TransactionPage } from './transaction';
import { TransactionsPage } from './transactions-page';

const page: TransactionPage = {
  items: [
    {
      _id: 'a1',
      date: '2026-11-12',
      merchant: 'Swiggy',
      description: 'UPI/SWIGGY',
      category: 'Food',
      amountPaise: 45_000,
      direction: 'debit',
    },
    {
      _id: 'a2',
      date: '2026-11-01',
      merchant: 'ACME Tech',
      description: 'SALARY',
      category: 'Income',
      amountPaise: 14_500_000,
      direction: 'credit',
    },
  ],
  total: 30,
  page: 1,
  pageSize: 25,
};

describe('TransactionsPage', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
    });
  });

  const isList = (url: string) => url === `${API_URL}/api/transactions`;

  async function render() {
    const fixture = TestBed.createComponent(TransactionsPage);
    const http = TestBed.inject(HttpTestingController);
    http.expectOne(`${API_URL}/api/months`).flush(['2026-11', '2026-10']);
    http.expectOne((r) => isList(r.url)).flush(page);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    const nextList = (): TestRequest => http.expectOne((r) => isList(r.url));
    return { fixture, element, http, nextList };
  }

  function choose(element: HTMLElement, selector: string, value: string) {
    const select = element.querySelector<HTMLSelectElement>(selector)!;
    select.value = value;
    select.dispatchEvent(new Event('change'));
    return select;
  }

  it('lists rows with debits and credits told apart', async () => {
    const { element } = await render();
    const rows = element.querySelectorAll('tbody tr');
    expect(rows).toHaveLength(2);
    expect(rows[0]!.textContent).toContain('12 Nov 2026');
    expect(rows[0]!.textContent).toContain('Rs 450');
    expect(rows[0]!.querySelector('select')!.value).toBe('Food');
    expect(rows[0]!.querySelector('.amount.credit')).toBeNull();
    expect(rows[1]!.querySelector('.amount.credit')!.textContent).toContain('+Rs 1,45,000');
    expect(element.textContent).toContain('1–2 of 30');
  });

  it('saves a category as soon as it is changed', async () => {
    const { fixture, element, http } = await render();

    const select = choose(element, 'tbody select', 'Groceries');
    const patch = http.expectOne({ method: 'PATCH', url: `${API_URL}/api/transactions/a1` });
    expect(patch.request.body).toEqual({ category: 'Groceries' });
    patch.flush({});
    await fixture.whenStable();

    expect(select.value).toBe('Groceries');
  });

  it('puts the dropdown back when saving fails', async () => {
    const { fixture, element, http } = await render();

    const select = choose(element, 'tbody select', 'Groceries');
    http
      .expectOne(`${API_URL}/api/transactions/a1`)
      .flush(null, { status: 500, statusText: 'Server Error' });
    await fixture.whenStable();

    expect(select.value).toBe('Food');
    expect(element.textContent).toContain('Could not change the category for Swiggy.');
  });

  it('sends the filters and pages through the results', async () => {
    const { fixture, element, nextList } = await render();

    const next = Array.from(element.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Next',
    )!;
    next.click();
    let request = nextList();
    expect(request.request.params.get('page')).toBe('2');
    request.flush({ ...page, page: 2 });
    await fixture.whenStable();

    choose(element, 'select[name=month]', '2026-10');
    request = nextList();
    expect(request.request.params.get('month')).toBe('2026-10');
    expect(request.request.params.get('page')).toBe('1');
    request.flush(page);

    choose(element, 'select[name=category]', 'Food');
    nextList().flush(page);

    const search = element.querySelector<HTMLInputElement>('input[type=search]')!;
    search.value = 'swig';
    search.dispatchEvent(new Event('input'));
    // Typing is debounced.
    await vi.waitFor(() => {
      request = nextList();
    });
    expect(request.request.params.get('search')).toBe('swig');
    expect(request.request.params.get('category')).toBe('Food');
    expect(request.request.params.get('month')).toBe('2026-10');
    request.flush({ ...page, items: [], total: 0 });
    await fixture.whenStable();

    expect(element.textContent).toContain('No transactions found.');
  });
});
