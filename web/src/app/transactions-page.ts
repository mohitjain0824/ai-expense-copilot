import { DatePipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { catchError, debounceTime, distinctUntilChanged, of, Subject, switchMap } from 'rxjs';
import { API_URL } from './api-url';
import { CATEGORIES } from './categories';
import { RupeesPipe } from './money';
import { Transaction, TransactionPage } from './transaction';

@Component({
  selector: 'app-transactions-page',
  imports: [DatePipe, MatButtonModule, MatFormFieldModule, MatInputModule, RupeesPipe],
  template: `
    <h1>Transactions</h1>

    <div class="filters">
      <mat-form-field subscriptSizing="dynamic">
        <mat-label>Month</mat-label>
        <select
          matNativeControl
          #monthPicker
          name="month"
          (change)="filter('month', monthPicker.value)"
        >
          <option value="">All months</option>
          @for (m of months(); track m) {
            <option [value]="m">{{ m + '-01' | date: 'MMMM y' }}</option>
          }
        </select>
      </mat-form-field>
      <mat-form-field subscriptSizing="dynamic">
        <mat-label>Category</mat-label>
        <select
          matNativeControl
          #categoryPicker
          name="category"
          (change)="filter('category', categoryPicker.value)"
        >
          <option value="">All categories</option>
          @for (c of categories; track c) {
            <option [value]="c">{{ c }}</option>
          }
        </select>
      </mat-form-field>
      <mat-form-field subscriptSizing="dynamic">
        <mat-label>Search</mat-label>
        <input
          matInput
          #searchBox
          type="search"
          maxlength="100"
          placeholder="Merchant or description"
          (input)="searches.next(searchBox.value)"
        />
      </mat-form-field>
    </div>

    @if (saveError()) {
      <p class="error" role="alert">{{ saveError() }}</p>
    }

    @if (failed()) {
      <p class="error" role="alert">Could not load the transactions.</p>
      <button mat-stroked-button type="button" (click)="load()">Retry</button>
    } @else if (result(); as r) {
      @if (r.total) {
        <table>
          <thead>
            <tr>
              <th>Date</th>
              <th>Merchant</th>
              <th>Description</th>
              <th>Category</th>
              <th class="amount">Amount</th>
            </tr>
          </thead>
          <tbody>
            @for (t of r.items; track t._id) {
              <tr>
                <td class="date">{{ t.date | date: 'd MMM y' }}</td>
                <td class="merchant">{{ t.merchant }}</td>
                <td class="description">{{ t.description }}</td>
                <td class="category">
                  <select
                    #picker
                    [attr.aria-label]="'Category for ' + t.merchant"
                    [disabled]="saving() === t._id"
                    (change)="setCategory(t, picker)"
                  >
                    @for (c of categories; track c) {
                      <option [value]="c" [selected]="c === t.category">{{ c }}</option>
                    }
                  </select>
                </td>
                <td class="amount" [class.credit]="t.direction === 'credit'">
                  {{ t.direction === 'credit' ? '+' : '' }}{{ t.amountPaise | rupees }}
                </td>
              </tr>
            }
          </tbody>
        </table>

        <div class="pager">
          <span>{{ range() }}</span>
          <button mat-stroked-button type="button" [disabled]="page() === 1" (click)="turn(-1)">
            Previous
          </button>
          <button
            mat-stroked-button
            type="button"
            [disabled]="page() * r.pageSize >= r.total"
            (click)="turn(1)"
          >
            Next
          </button>
        </div>
      } @else {
        <p>No transactions found.</p>
      }
    } @else {
      <p role="status">Loading…</p>
    }
  `,
  styles: `
    h1 {
      margin-top: 0;
      font-size: 24px;
    }
    .filters {
      display: flex;
      flex-wrap: wrap;
      gap: 12px;
      margin-bottom: 16px;
    }
    .filters mat-form-field {
      flex: 1 1 180px;
    }
    .error {
      color: var(--mat-sys-error);
    }
    table {
      width: 100%;
      border-collapse: collapse;
      font-size: 14px;
    }
    th,
    td {
      padding: 8px;
      text-align: left;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
    }
    .date {
      white-space: nowrap;
    }
    .description {
      color: var(--mat-sys-on-surface-variant);
      overflow-wrap: anywhere;
    }
    .amount {
      text-align: right;
      white-space: nowrap;
    }
    td.amount {
      color: #c62828;
    }
    td.amount.credit {
      color: #2e7d32;
    }
    select {
      font: inherit;
      padding: 4px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: 6px;
      background: var(--mat-sys-surface);
      color: inherit;
    }
    .pager {
      display: flex;
      justify-content: flex-end;
      align-items: center;
      gap: 8px;
      margin-top: 12px;
    }
    /* On a phone each row becomes a small block instead of five cramped columns. */
    @media (max-width: 700px) {
      thead {
        display: none;
      }
      table,
      tbody {
        display: block;
      }
      tr {
        display: grid;
        grid-template-columns: 1fr auto;
        grid-template-areas:
          'merchant amount'
          'description description'
          'date category';
        align-items: center;
        gap: 4px 8px;
        padding: 10px 0;
        border-bottom: 1px solid var(--mat-sys-outline-variant);
      }
      td {
        padding: 0;
        border: 0;
      }
      .merchant {
        grid-area: merchant;
        font-weight: 500;
      }
      .amount {
        grid-area: amount;
      }
      .description {
        grid-area: description;
        font-size: 12px;
      }
      .date {
        grid-area: date;
      }
      .category {
        grid-area: category;
      }
    }
  `,
})
export class TransactionsPage {
  private readonly http = inject(HttpClient);
  private readonly requested = new Subject<void>();
  private filters = { month: '', category: '', search: '' };

  protected readonly categories = CATEGORIES;
  protected readonly searches = new Subject<string>();
  protected readonly months = signal<string[]>([]);
  protected readonly page = signal(1);
  protected readonly result = signal<TransactionPage | null>(null);
  protected readonly failed = signal(false);
  protected readonly saving = signal('');
  protected readonly saveError = signal('');

  protected readonly range = computed(() => {
    const r = this.result();
    if (!r) return '';
    const first = (r.page - 1) * r.pageSize + 1;
    return `${first}–${first + r.items.length - 1} of ${r.total}`;
  });

  constructor() {
    this.requested
      .pipe(
        // Drops the answer to filters that have since changed.
        switchMap(() =>
          this.http
            .get<TransactionPage>(`${API_URL}/api/transactions`, {
              params: { ...this.filters, page: this.page() },
            })
            .pipe(catchError(() => of(null))),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((result) => {
        this.result.set(result);
        this.failed.set(!result);
      });
    this.searches
      .pipe(debounceTime(300), distinctUntilChanged(), takeUntilDestroyed())
      .subscribe((search) => this.filter('search', search));
    // Without the list only "All months" is offered, which still works.
    this.http.get<string[]>(`${API_URL}/api/months`).subscribe({
      next: (months) => this.months.set(months),
      error: () => {},
    });
    this.load();
  }

  protected load(): void {
    this.failed.set(false);
    this.requested.next();
  }

  protected filter(name: 'month' | 'category' | 'search', value: string): void {
    this.filters = { ...this.filters, [name]: value };
    this.page.set(1);
    this.load();
  }

  protected turn(by: number): void {
    this.page.update((page) => page + by);
    this.load();
  }

  protected setCategory(transaction: Transaction, picker: HTMLSelectElement): void {
    const category = picker.value;
    this.saving.set(transaction._id);
    this.saveError.set('');
    this.http.patch(`${API_URL}/api/transactions/${transaction._id}`, { category }).subscribe({
      next: () => {
        this.saving.set('');
        this.result.update(
          (r) =>
            r && {
              ...r,
              items: r.items.map((t) => (t._id === transaction._id ? { ...t, category } : t)),
            },
        );
      },
      error: () => {
        this.saving.set('');
        // Puts the dropdown back to what is still saved.
        picker.value = transaction.category;
        this.saveError.set(`Could not change the category for ${transaction.merchant}.`);
      },
    });
  }
}
