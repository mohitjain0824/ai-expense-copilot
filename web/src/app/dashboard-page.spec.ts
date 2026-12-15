import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideEchartsCore } from 'ngx-echarts';
import { API_URL } from './api-url';
import { DashboardPage } from './dashboard-page';
import { Summary } from './summary';

const summary: Summary = {
  month: '2026-11',
  totalSpendPaise: 15_737_400,
  totalIncomePaise: 14_500_000,
  byCategory: [
    { category: 'Food', paise: 1_476_700 },
    { category: 'Travel', paise: 1_076_200 },
  ],
  topMerchants: [{ merchant: 'Amazon', paise: 1_024_900 }],
  previous: {
    month: '2026-10',
    totalSpendPaise: 10_264_700,
    totalIncomePaise: 14_500_000,
    byCategory: [],
    topMerchants: [],
  },
};

describe('DashboardPage', () => {
  // jsdom cannot draw, so a stand-in for ECharts records what it was asked to draw.
  const setOption = vi.fn();
  const chart = {
    setOption,
    resize: () => {},
    dispose: () => {},
    isDisposed: () => false,
    on: () => {},
    off: () => {},
  };

  beforeEach(() => {
    setOption.mockClear();
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
      },
    );
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
    });
    TestBed.overrideComponent(DashboardPage, {
      set: { providers: [provideEchartsCore({ echarts: { init: () => chart } })] },
    });
  });

  afterEach(() => vi.unstubAllGlobals());

  async function render(months: string[]) {
    const fixture = TestBed.createComponent(DashboardPage);
    const http = TestBed.inject(HttpTestingController);
    http.expectOne(`${API_URL}/api/months`).flush(months);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    const text = (selector: string) =>
      element.querySelector(selector)!.textContent!.replace(/\s+/g, ' ').trim();
    return { fixture, element, http, text };
  }

  const expectSummary = (http: HttpTestingController, month: string) =>
    http.expectOne(`${API_URL}/api/summary?month=${month}`);

  it('shows the latest month: stat cards, chart and top merchants', async () => {
    const { fixture, element, http, text } = await render(['2026-11', '2026-10']);
    expectSummary(http, '2026-11').flush(summary);
    await fixture.whenStable();

    expect(element.querySelector('select')!.value).toBe('2026-11');
    expect(text('.spend')).toContain('Rs 1,57,374');
    expect(text('.income')).toContain('Rs 1,45,000');
    expect(text('.change')).toContain('+Rs 54,727');
    expect(text('.change')).toContain('53% more spend than October');
    expect(element.querySelector('ol li span')!.textContent).toBe('Amazon');
    expect(text('ol li strong')).toBe('Rs 10,249');

    await vi.waitFor(() => expect(setOption).toHaveBeenCalled());
    const option = setOption.mock.lastCall![0];
    expect(option.yAxis.data).toEqual(['Food', 'Travel']);
    expect(option.series[0].data).toEqual([1_476_700, 1_076_200]);
  });

  it('loads another month when it is picked', async () => {
    const { fixture, element, http, text } = await render(['2026-11', '2026-10']);
    expectSummary(http, '2026-11').flush(summary);
    await fixture.whenStable();

    const select = element.querySelector('select')!;
    select.value = '2026-10';
    select.dispatchEvent(new Event('change'));
    expectSummary(http, '2026-10').flush({
      ...summary,
      month: '2026-10',
      totalSpendPaise: 10_264_700,
      previous: { ...summary.previous, month: '2026-09', totalSpendPaise: 0 },
    });
    await fixture.whenStable();

    expect(text('.spend')).toContain('Rs 1,02,647');
    expect(text('.change')).toContain('No data for September 2026');
  });

  it('points to Upload when there is no data', async () => {
    const { element } = await render([]);
    expect(element.textContent).toContain('Nothing to show yet');
    expect(element.querySelector('a[href="/upload"]')).not.toBeNull();
  });
});
