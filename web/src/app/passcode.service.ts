import { Injectable, signal } from '@angular/core';

const STORAGE_KEY = 'pilot-passcode';

@Injectable({ providedIn: 'root' })
export class PasscodeService {
  private readonly value = signal(localStorage.getItem(STORAGE_KEY) ?? '');
  private readonly refusal = signal('');

  readonly passcode = this.value.asReadonly();
  /** Why the API refused the last passcode entered, or '' if it did not. */
  readonly rejected = this.refusal.asReadonly();

  save(passcode: string): void {
    localStorage.setItem(STORAGE_KEY, passcode);
    this.value.set(passcode);
    this.refusal.set('');
  }

  reject(reason = 'Wrong passcode. Try again.'): void {
    localStorage.removeItem(STORAGE_KEY);
    this.value.set('');
    this.refusal.set(reason);
  }
}
