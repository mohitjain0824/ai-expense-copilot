import { Component, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { PasscodeService } from './passcode.service';

@Component({
  selector: 'app-passcode-screen',
  imports: [MatButtonModule, MatCardModule, MatFormFieldModule, MatInputModule],
  template: `
    <mat-card appearance="outlined">
      <mat-card-header>
        <mat-card-title>Enter passcode</mat-card-title>
      </mat-card-header>
      <mat-card-content>
        @if (passcodes.rejected()) {
          <p class="error" role="alert">{{ passcodes.rejected() }}</p>
        }
        <form (submit)="submit($event)">
          <mat-form-field>
            <mat-label>Passcode</mat-label>
            <input
              matInput
              type="password"
              autocomplete="current-password"
              [value]="draft()"
              (input)="draft.set($any($event.target).value)"
            />
          </mat-form-field>
          <button mat-flat-button type="submit" [disabled]="!draft().trim()">Continue</button>
        </form>
      </mat-card-content>
    </mat-card>
  `,
  styles: `
    form { display: flex; flex-direction: column; margin-top: 16px; }
    .error { color: var(--mat-sys-error); }
  `,
})
export class PasscodeScreen {
  protected readonly passcodes = inject(PasscodeService);
  protected readonly draft = signal('');

  protected submit(event: Event): void {
    event.preventDefault();
    const passcode = this.draft().trim();
    if (passcode) this.passcodes.save(passcode);
  }
}
