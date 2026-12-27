import { Component, DOCUMENT, computed, effect, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { MatDialog, MatDialogRef } from '@angular/material/dialog';
import { Title } from '@angular/platform-browser';
import { NavigationEnd, Router, RouterOutlet } from '@angular/router';
import { filter, map } from 'rxjs';

import { TextKey, TextService } from './core/i18n/text.service';
import { EDITORS, ModuleEditor } from './core/modules/module-editor';
import { KeptFocus } from './core/page/kept-focus';
import { SessionService } from './core/session/session.service';
import { FactoryReset } from './factory-reset/factory-reset';
import { WaitingComponent } from './factory-reset/waiting.component';
import { LoginAgainComponent } from './session/login-again.component';
import { LoginPageComponent } from './session/login-page.component';
import { entryOf, navigationOf } from './shell/navigation';
import { ShellComponent } from './shell/shell.component';

/** What a route says about its page. */
interface PageData {
  readonly withoutLogin?: boolean;
  /** For a page without an entry in the navigation. */
  readonly name?: TextKey;
}

@Component({
  selector: 'app-root',
  imports: [LoginPageComponent, RouterOutlet, ShellComponent, WaitingComponent],
  template: `
    @if (reset.waiting()) {
      <app-factory-reset-waiting />
    } @else if (session.signedIn()) {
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
  protected readonly reset = inject(FactoryReset);
  private readonly dialogs = inject(MatDialog);
  private readonly router = inject(Router);

  private readonly page = toSignal(
    this.router.events.pipe(
      filter((event) => event instanceof NavigationEnd),
      map(({ urlAfterRedirects: url }) => ({
        url,
        ...(this.router.routerState.snapshot.root.firstChild?.data as PageData | undefined),
      })),
    ),
  );
  /** Whether the current page is one that needs no login. */
  protected readonly withoutLogin = computed(() => this.page()?.withoutLogin === true);

  constructor() {
    const texts = inject(TextService);
    const document = inject(DOCUMENT);
    const title = inject(Title);
    const editors = inject(EDITORS);
    effect(() => {
      document.documentElement.lang = texts.language();
      title.setTitle([...this.pageName(texts, editors), texts.t('app.name')].join(' · '));
    });
    inject(KeptFocus);

    let login: MatDialogRef<LoginAgainComponent> | undefined;
    effect(() => {
      // the page that waits for the box asks for no login: it begins anew when the box is back
      if (this.session.needsLogin() && !this.reset.waiting()) {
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

  /** Tells the tabs of the browser apart, and says where one is after a change of page. */
  private pageName({ t, language }: TextService, editors: readonly ModuleEditor[]): string[] {
    if (this.reset.waiting()) {
      return [t('reset.name')];
    }
    if (this.withoutLogin()) {
      return [t('certificate.title')];
    }
    if (!this.session.signedIn()) {
      return [t('login.title')];
    }
    const name = this.page()?.name;
    if (name) {
      return [t(name)];
    }
    const entry = entryOf(this.page()?.url ?? '/', navigationOf(editors, language(), t));
    return entry ? [entry.label] : [];
  }
}
