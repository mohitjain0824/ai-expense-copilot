import { Component, input } from '@angular/core';

@Component({
  selector: 'app-reconciled-badge',
  template: `<span [class.ok]="reconciled()">{{
    reconciled() ? 'Reconciled' : 'Not reconciled'
  }}</span>`,
  styles: `
    span {
      padding: 2px 10px;
      border-radius: 12px;
      white-space: nowrap;
      font-size: 13px;
      color: #fff;
      background: #c62828;
    }
    .ok { background: #2e7d32; }
  `,
})
export class ReconciledBadge {
  readonly reconciled = input.required<boolean>();
}
