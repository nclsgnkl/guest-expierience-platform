import { BreakpointObserver } from '@angular/cdk/layout';
import { Component, ElementRef, computed, inject, viewChild } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { MatDialog } from '@angular/material/dialog';
import { MatDividerModule } from '@angular/material/divider';
import { MatMenuModule } from '@angular/material/menu';
import {
  NavigationEnd,
  Router,
  RouterLink,
  RouterLinkActive,
  RouterOutlet,
  isActive,
} from '@angular/router';
import { NgIcon } from '@ng-icons/core';
import { distinctUntilChanged, filter, map, startWith, skip } from 'rxjs';

import { HouseStore } from '../core/house/house.store';
import { LANGUAGES, TextService } from '../core/i18n/text.service';
import { EDITORS } from '../core/modules/module-editor';
import { UnsavedChanges } from '../core/page/unsaved-changes';
import { SessionService } from '../core/session/session.service';
import { Onboarding } from '../onboarding/onboarding';
import { SetupStripComponent } from '../onboarding/setup-strip.component';
import { ChangePasswordComponent } from '../session/change-password.component';
import { IN_BOTTOM_BAR, navigationOf } from './navigation';

/** The frame around every page: a side bar on the PC, the same as a bottom bar on the phone. */
@Component({
  selector: 'app-shell',
  imports: [
    MatDividerModule,
    MatMenuModule,
    NgIcon,
    RouterLink,
    RouterLinkActive,
    RouterOutlet,
    SetupStripComponent,
  ],
  templateUrl: './shell.component.html',
  styleUrl: './shell.component.css',
})
export class ShellComponent {
  private readonly dialogs = inject(MatDialog);
  private readonly unsaved = inject(UnsavedChanges);
  private readonly editors = inject(EDITORS);
  private readonly router = inject(Router);
  private readonly main = viewChild.required<ElementRef<HTMLElement>>('main');
  protected readonly session = inject(SessionService);
  protected readonly house = inject(HouseStore);
  protected readonly onboarding = inject(Onboarding);
  protected readonly texts = inject(TextService);
  protected readonly t = this.texts.t;
  /** As in the media queries of the CSS. */
  protected readonly narrow = toSignal(
    inject(BreakpointObserver)
      .observe('(max-width: 47.99rem)')
      .pipe(map(({ matches }) => matches)),
    { requireSync: true },
  );
  private readonly entries = computed(() =>
    navigationOf(this.editors, this.texts.language(), this.t),
  );
  protected readonly inBar = computed(() =>
    this.narrow() ? this.entries().slice(0, IN_BOTTOM_BAR) : this.entries(),
  );
  /** Entries that have no place in the bar of the phone. */
  protected readonly underMore = computed(() =>
    this.narrow() ? this.entries().slice(IN_BOTTOM_BAR) : [],
  );
  private readonly active = this.entries()
    .slice(IN_BOTTOM_BAR)
    .map(({ path }) => isActive(path, this.router));
  protected readonly isUnderMore = computed(
    () => this.narrow() && this.active.some((isHere) => isHere()),
  );
  protected readonly languages = LANGUAGES;
  protected readonly languageName = computed(
    () => LANGUAGES.find(({ code }) => code === this.texts.language())?.name,
  );

  constructor() {
    // for the name in the side bar; a page that needs more reports its own failure
    this.house.load().catch(() => undefined);
    this.onboarding.open();

    // another page begins at its top, also for the keyboard; a panel only lies over its page
    const page = () => this.router.routerState.snapshot.root.firstChild?.url.join('/');
    this.router.events
      .pipe(
        filter((event) => event instanceof NavigationEnd),
        map(page),
        startWith(page()),
        distinctUntilChanged(),
        skip(1),
        takeUntilDestroyed(),
      )
      .subscribe(() => {
        this.toContent();
        scrollTo(0, 0);
      });
  }

  protected toContent(): void {
    this.main().nativeElement.focus({ preventScroll: true });
  }

  protected async logout(): Promise<void> {
    if (await this.unsaved.mayLeave()) {
      await this.session.logout();
    }
  }

  protected changePassword(): void {
    this.dialogs.open(ChangePasswordComponent, { panelClass: 'sheet' });
  }
}
