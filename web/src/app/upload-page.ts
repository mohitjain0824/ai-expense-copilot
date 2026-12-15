import { DatePipe, DecimalPipe } from '@angular/common';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatDialog } from '@angular/material/dialog';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { API_URL } from './api-url';
import { ConfirmResetDialog } from './confirm-reset-dialog';
import { ReconciledBadge } from './reconciled-badge';
import { Statement } from './statement';

@Component({
  selector: 'app-upload-page',
  imports: [
    DatePipe,
    DecimalPipe,
    MatButtonModule,
    MatCardModule,
    MatProgressSpinnerModule,
    ReconciledBadge,
  ],
  template: `
    <div
      class="drop"
      [class.over]="dragging()"
      (dragover)="dragOver($event)"
      (dragleave)="dragging.set(false)"
      (drop)="drop($event)"
    >
      @if (uploading()) {
        <mat-spinner diameter="40" />
        <p role="status">Reading your statement...</p>
      } @else {
        <p>Drag and drop a statement PDF here</p>
        <button mat-flat-button type="button" (click)="picker.click()">Choose file</button>
        <p class="hint">Text PDFs up to 5 MB</p>
      }
      <input #picker type="file" accept="application/pdf,.pdf" hidden (change)="pick($event)" />
    </div>

    @if (error()) {
      <p class="error" role="alert">{{ error() }}</p>
    }

    @if (result(); as s) {
      <mat-card appearance="outlined" class="result">
        <mat-card-header>
          <mat-card-title>{{ s.bank }}</mat-card-title>
          <mat-card-subtitle>
            {{ s.periodFrom | date: 'd MMM y' }} to {{ s.periodTo | date: 'd MMM y' }}
          </mat-card-subtitle>
        </mat-card-header>
        <mat-card-content>
          <p>{{ s.rowCount }} rows</p>
          @if (s.duplicateCount) {
            <p class="hint">{{ s.duplicateCount }} already saved, skipped.</p>
          }
          <app-reconciled-badge [reconciled]="s.reconciled" />
          @if (!s.reconciled) {
            <p class="hint">Off by Rs {{ s.differencePaise / 100 | number: '1.2-2' : 'en-IN' }}</p>
          }
        </mat-card-content>
      </mat-card>
    }

    <h2>Uploaded statements</h2>
    @if (listFailed()) {
      <p class="error" role="alert">Could not load the list.</p>
      <button mat-stroked-button type="button" (click)="load()">Retry</button>
    } @else {
      <ul>
        @for (s of statements(); track s._id) {
          <li>
            <div>
              <strong>{{ s.bank }}</strong> ··{{ s.accountLast4 }}
              <div class="hint">
                {{ s.periodFrom | date: 'd MMM y' }} to {{ s.periodTo | date: 'd MMM y' }},
                {{ s.rowCount }} rows
              </div>
            </div>
            <app-reconciled-badge [reconciled]="s.reconciled" />
          </li>
        } @empty {
          <li class="hint">Nothing uploaded yet.</li>
        }
      </ul>
    }

    <button mat-stroked-button type="button" [disabled]="uploading()" (click)="reset()">
      Reset data
    </button>
  `,
  styles: `
    :host { display: block; max-width: 480px; margin: 0 auto; }
    .drop {
      display: flex;
      flex-direction: column;
      align-items: center;
      padding: 24px;
      border: 2px dashed var(--mat-sys-outline);
      border-radius: 12px;
      text-align: center;
    }
    .drop.over { border-color: var(--mat-sys-primary); background: var(--mat-sys-primary-container); }
    .result { margin-top: 16px; }
    .result mat-card-content { padding-top: 8px; }
    .error { color: var(--mat-sys-error); }
    .hint { color: var(--mat-sys-on-surface-variant); font-size: 13px; }
    ul { list-style: none; padding: 0; }
    li {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      padding: 8px 0;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
    }
  `,
})
export class UploadPage {
  private readonly http = inject(HttpClient);
  private readonly dialog = inject(MatDialog);

  protected readonly dragging = signal(false);
  protected readonly uploading = signal(false);
  protected readonly error = signal('');
  protected readonly result = signal<Statement | null>(null);
  protected readonly statements = signal<Statement[]>([]);
  protected readonly listFailed = signal(false);

  constructor() {
    this.load();
  }

  protected load(): void {
    this.listFailed.set(false);
    this.http.get<Statement[]>(`${API_URL}/api/statements`).subscribe({
      next: (statements) => this.statements.set(statements),
      error: () => this.listFailed.set(true),
    });
  }

  protected dragOver(event: DragEvent): void {
    // Without this the browser opens the dropped file instead of handing it to us.
    event.preventDefault();
    this.dragging.set(true);
  }

  protected drop(event: DragEvent): void {
    event.preventDefault();
    this.dragging.set(false);
    this.upload(event.dataTransfer?.files[0]);
  }

  protected pick(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.upload(input.files?.[0]);
    // Lets the same file be chosen again.
    input.value = '';
  }

  private upload(file: File | undefined): void {
    if (!file || this.uploading()) return;
    const body = new FormData();
    body.append('file', file);
    this.uploading.set(true);
    this.error.set('');
    this.result.set(null);
    this.http.post<Statement>(`${API_URL}/api/statements`, body).subscribe({
      next: (statement) => {
        this.uploading.set(false);
        this.result.set(statement);
        this.load();
      },
      error: (response: HttpErrorResponse) => {
        this.uploading.set(false);
        this.error.set(response.error?.error ?? 'Upload failed. Is the API running?');
      },
    });
  }

  protected reset(): void {
    this.dialog
      .open<ConfirmResetDialog, unknown, boolean>(ConfirmResetDialog)
      .afterClosed()
      .subscribe((confirmed) => {
        if (!confirmed) return;
        this.error.set('');
        this.http.delete(`${API_URL}/api/data`).subscribe({
          next: () => {
            this.result.set(null);
            this.load();
          },
          error: () => this.error.set('Reset failed.'),
        });
      });
  }
}
