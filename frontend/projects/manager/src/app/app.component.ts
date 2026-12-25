import { Component, DOCUMENT, effect, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { MatDialog, MatDialogRef } from '@angular/material/dialog';
import { Title } from '@angular/platform-browser';
import { NavigationEnd, Router, RouterOutlet } from '@angular/router';
import { filter, map } from 'rxjs';

import { TextService } from './core/i18n/text.service';
import { SessionService } from './core/session/session.service';
import { LoginAgainComponent } from './session/login-again.component';
import { LoginPageComponent } from './session/login-page.component';
import { ShellComponent } from './shell/shell.component';

@Component({
  selector: 'app-root',
  imports: [LoginPageComponent, RouterOutlet, ShellComponent],
  template: `
    @if (session.signedIn()) {
      <!-- built anew for another user: nothing of the page before is left -->
      @for (page of [session.page()]; track page) {
        <app-shell />
      }
    } @else if (withoutLogin()) {
      <main class="page"><router-outlet /></main>
    } @else {
      <app-login-page />
    }
  `,
})
export class App {
  protected readonly session = inject(SessionService);
  private readonly dialogs = inject(MatDialog);
  private readonly router = inject(Router);

  /** Whether the current page is one that needs no login. */
  protected readonly withoutLogin = toSignal(
    this.router.events.pipe(
      filter((event) => event instanceof NavigationEnd),
      map(() => this.router.routerState.snapshot.root.firstChild?.data['withoutLogin'] === true),
    ),
    { initialValue: false },
  );

  constructor() {
    const texts = inject(TextService);
    const document = inject(DOCUMENT);
    const title = inject(Title);
    effect(() => {
      document.documentElement.lang = texts.language();
      title.setTitle(texts.t('app.name'));
    });

    let login: MatDialogRef<LoginAgainComponent> | undefined;
    effect(() => {
      if (this.session.needsLogin()) {
        login ??= this.dialogs.open(LoginAgainComponent, {
          disableClose: true,
          panelClass: 'sheet',
        });
      } else {
        login?.close();
        login = undefined;
      }
    });

    let page = this.session.page();
    effect(() => {
      // also dialogs belong to the page of the user before
      if (page !== this.session.page() || !this.session.signedIn()) {
        page = this.session.page();
        this.dialogs.closeAll();
      }
    });
  }
}
