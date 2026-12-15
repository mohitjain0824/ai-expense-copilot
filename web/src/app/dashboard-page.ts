import { DatePipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { RouterLink } from '@angular/router';
import { BarChart } from 'echarts/charts';
import { GridComponent, TooltipComponent } from 'echarts/components';
import * as echarts from 'echarts/core';
import { CanvasRenderer } from 'echarts/renderers';
import { NgxEchartsDirective, provideEchartsCore } from 'ngx-echarts';
import { catchError, of, Subject, switchMap } from 'rxjs';
import { API_URL } from './api-url';
import { formatRupees, RupeesPipe } from './money';
import { Summary } from './summary';

// Only the parts of ECharts this chart draws with, to keep the download small.
echarts.use([BarChart, GridComponent, TooltipComponent, CanvasRenderer]);

@Component({
  selector: 'app-dashboard-page',
  imports: [
    DatePipe,
    MatButtonModule,
    MatCardModule,
    MatFormFieldModule,
    MatInputModule,
    NgxEchartsDirective,
    RouterLink,
    RupeesPipe,
  ],
  providers: [provideEchartsCore({ echarts })],
  template: `
    <header>
      <h1>Dashboard</h1>
      @if (months()?.length) {
        <mat-form-field subscriptSizing="dynamic">
          <mat-label>Month</mat-label>
          <select matNativeControl #picker (change)="selectMonth(picker.value)">
            @for (m of months(); track m) {
              <option [value]="m" [selected]="m === month()">
                {{ m + '-01' | date: 'MMMM y' }}
              </option>
            }
          </select>
        </mat-form-field>
      }
    </header>

    @if (failed()) {
      <p class="error" role="alert">Could not load the dashboard.</p>
      <button mat-stroked-button type="button" (click)="retry()">Retry</button>
    } @else if (months()?.length === 0) {
      <p>Nothing to show yet. <a routerLink="/upload">Upload a statement</a>.</p>
    } @else if (summary(); as s) {
      <div class="stats">
        <mat-card appearance="outlined" class="spend">
          <mat-card-content>
            <div class="label">Spend</div>
            <div class="value">{{ s.totalSpendPaise | rupees }}</div>
          </mat-card-content>
        </mat-card>
        <mat-card appearance="outlined" class="income">
          <mat-card-content>
            <div class="label">Income</div>
            <div class="value">{{ s.totalIncomePaise | rupees }}</div>
          </mat-card-content>
        </mat-card>
        <mat-card appearance="outlined" class="change">
          <mat-card-content>
            <div class="label">Change vs last month</div>
            @if (change(); as c) {
              <div class="value">{{ c.amount }}</div>
              <div class="hint">{{ c.note }} {{ s.previous.month + '-01' | date: 'MMMM' }}</div>
            } @else {
              <div class="value">—</div>
              <div class="hint">No data for {{ s.previous.month + '-01' | date: 'MMMM y' }}</div>
            }
          </mat-card-content>
        </mat-card>
      </div>

      <div class="panels">
        <mat-card appearance="outlined">
          <mat-card-content>
            <h2>Spend by category</h2>
            @if (categories().length) {
              <div
                echarts
                class="chart"
                [options]="chart()"
                [style.height.px]="chartHeight()"
              ></div>
              <!-- The same figures for screen readers, which cannot read the chart. -->
              <table class="visually-hidden">
                <caption>
                  Spend by category
                </caption>
                @for (c of categories(); track c.category) {
                  <tr>
                    <th scope="row">{{ c.category }}</th>
                    <td>{{ c.paise | rupees }}</td>
                  </tr>
                }
              </table>
            } @else {
              <p class="hint">No spend this month.</p>
            }
          </mat-card-content>
        </mat-card>

        <mat-card appearance="outlined">
          <mat-card-content>
            <h2>Top 5 merchants</h2>
            <ol>
              @for (m of s.topMerchants; track m.merchant) {
                <li>
                  <span>{{ m.merchant }}</span>
                  <strong>{{ m.paise | rupees }}</strong>
                </li>
              }
            </ol>
          </mat-card-content>
        </mat-card>
      </div>
    } @else {
      <p role="status">Loading…</p>
    }
  `,
  styles: `
    header {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      margin-bottom: 16px;
    }
    h1 {
      margin: 0;
      font-size: 24px;
    }
    h2 {
      margin: 0 0 12px;
      font-size: 16px;
    }
    .stats,
    .panels {
      display: grid;
      gap: 16px;
      margin-bottom: 16px;
    }
    .stats {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
    .panels {
      grid-template-columns: minmax(0, 3fr) minmax(0, 2fr);
      align-items: start;
    }
    .label {
      font-size: 13px;
      color: var(--mat-sys-on-surface-variant);
    }
    .value {
      font-size: 28px;
      font-weight: 500;
    }
    .hint {
      font-size: 13px;
      color: var(--mat-sys-on-surface-variant);
    }
    .error {
      color: var(--mat-sys-error);
    }
    ol {
      margin: 0;
      padding-left: 20px;
    }
    li {
      padding: 8px 0;
    }
    li span {
      display: inline-block;
      min-width: 0;
      margin-right: 8px;
    }
    li strong {
      float: right;
      font-weight: 500;
    }
    .visually-hidden {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
      white-space: nowrap;
    }
    @media (max-width: 700px) {
      .stats,
      .panels {
        grid-template-columns: minmax(0, 1fr);
      }
    }
  `,
})
export class DashboardPage {
  private readonly http = inject(HttpClient);
  private readonly requested = new Subject<string>();

  protected readonly months = signal<string[] | null>(null);
  protected readonly month = signal('');
  protected readonly summary = signal<Summary | null>(null);
  protected readonly failed = signal(false);

  protected readonly change = computed(() => {
    const s = this.summary();
    if (!s || !this.months()?.includes(s.previous.month)) return null;
    const difference = s.totalSpendPaise - s.previous.totalSpendPaise;
    const before = s.previous.totalSpendPaise;
    const percent = before > 0 ? `${Math.round((Math.abs(difference) / before) * 100)}% ` : '';
    return {
      amount: `${difference > 0 ? '+' : ''}${formatRupees(difference)}`,
      note:
        difference === 0
          ? 'Same spend as'
          : `${percent}${difference > 0 ? 'more' : 'less'} spend than`,
    };
  });

  // A category that refunds took to zero or below has no bar to draw.
  protected readonly categories = computed(
    () => this.summary()?.byCategory.filter((c) => c.paise > 0) ?? [],
  );
  protected readonly chartHeight = computed(() => this.categories().length * 34 + 8);

  protected readonly chart = computed(() => ({
    grid: { left: 116, right: 88, top: 4, bottom: 4 },
    tooltip: { trigger: 'item', valueFormatter: (paise: number) => formatRupees(paise) },
    xAxis: { type: 'value', show: false },
    yAxis: {
      type: 'category',
      // The list arrives largest first; this puts the largest at the top.
      inverse: true,
      axisLine: { show: false },
      axisTick: { show: false },
      data: this.categories().map((c) => c.category),
    },
    series: [
      {
        type: 'bar',
        barWidth: 16,
        itemStyle: { color: '#2a78d6', borderRadius: [0, 4, 4, 0] },
        label: {
          show: true,
          position: 'right',
          formatter: ({ value }: { value: number }) => formatRupees(value),
        },
        data: this.categories().map((c) => c.paise),
      },
    ],
  }));

  constructor() {
    this.requested
      .pipe(
        // Drops the answer for a month that is no longer the one picked.
        switchMap((month) =>
          this.http
            .get<Summary>(`${API_URL}/api/summary`, { params: { month } })
            .pipe(catchError(() => of(null))),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((summary) => {
        this.summary.set(summary);
        this.failed.set(!summary);
      });
    this.loadMonths();
  }

  protected selectMonth(month: string): void {
    this.month.set(month);
    this.summary.set(null);
    this.failed.set(false);
    this.requested.next(month);
  }

  protected retry(): void {
    if (this.month()) this.selectMonth(this.month());
    else this.loadMonths();
  }

  private loadMonths(): void {
    this.failed.set(false);
    this.http.get<string[]>(`${API_URL}/api/months`).subscribe({
      next: (months) => {
        this.months.set(months);
        // The API lists the latest month first.
        if (months[0]) this.selectMonth(months[0]);
      },
      error: () => this.failed.set(true),
    });
  }
}
