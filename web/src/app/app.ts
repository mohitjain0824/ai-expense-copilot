import { Component, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { PasscodeScreen } from './passcode-screen';
import { PasscodeService } from './passcode.service';

@Component({
  selector: 'app-root',
  imports: [MatButtonModule, PasscodeScreen, RouterLink, RouterLinkActive, RouterOutlet],
  template: `
    @if (passcodes.passcode()) {
      <nav aria-label="Main">
        @for (link of links; track link.path) {
          <a
            mat-button
            [routerLink]="link.path"
            routerLinkActive="active"
            [routerLinkActiveOptions]="{ exact: true }"
            ariaCurrentWhenActive="page"
            >{{ link.label }}</a
          >
        }
      </nav>
      <main>
        <router-outlet />
      </main>
    } @else {
      <main class="narrow">
        <app-passcode-screen />
      </main>
    }
  `,
  styles: `
    nav {
      display: flex;
      flex-wrap: wrap;
      justify-content: center;
      gap: 4px;
      padding: 8px;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
    }
    nav a {
      min-width: 0;
    }
    nav a.active {
      background: var(--mat-sys-primary-container);
    }
    main {
      max-width: 960px;
      margin: 0 auto;
      padding: 24px 16px;
    }
    main.narrow {
      max-width: 480px;
      margin-top: 24px;
    }
  `,
})
export class App {
  protected readonly passcodes = inject(PasscodeService);
  protected readonly links = [
    { path: '/', label: 'Dashboard' },
    { path: '/transactions', label: 'Transactions' },
    { path: '/upload', label: 'Upload' },
    { path: '/chat', label: 'Chat' },
  ];
}
