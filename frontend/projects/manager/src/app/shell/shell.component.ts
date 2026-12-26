import { BreakpointObserver } from '@angular/cdk/layout';
import { Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { MatDialog } from '@angular/material/dialog';
import { MatDividerModule } from '@angular/material/divider';
import { MatMenuModule } from '@angular/material/menu';
import { Router, RouterLink, RouterLinkActive, RouterOutlet, isActive } from '@angular/router';
import { NgIcon } from '@ng-icons/core';
import { map } from 'rxjs';

import { HouseStore } from '../core/house/house.store';
import { LANGUAGES, TextService } from '../core/i18n/text.service';
import { UnsavedChanges } from '../core/page/unsaved-changes';
import { SessionService } from '../core/session/session.service';
import { ChangePasswordComponent } from '../session/change-password.component';
import { IN_BOTTOM_BAR, NAVIGATION } from './navigation';

/** The frame around every page: a side bar on the PC, the same as a bottom bar on the phone. */
@Component({
  selector: 'app-shell',
  imports: [MatDividerModule, MatMenuModule, NgIcon, RouterLink, RouterLinkActive, RouterOutlet],
  templateUrl: './shell.component.html',
  styleUrl: './shell.component.css',
})
export class ShellComponent {
  private readonly dialogs = inject(MatDialog);
  private readonly unsaved = inject(UnsavedChanges);
  protected readonly session = inject(SessionService);
  protected readonly house = inject(HouseStore);
  protected readonly texts = inject(TextService);
  protected readonly t = this.texts.t;
  /** As in the media queries of the CSS. */
  protected readonly narrow = toSignal(
    inject(BreakpointObserver)
      .observe('(max-width: 47.99rem)')
      .pipe(map(({ matches }) => matches)),
    { requireSync: true },
  );
  protected readonly inBar = computed(() =>
    this.narrow() ? NAVIGATION.slice(0, IN_BOTTOM_BAR) : NAVIGATION,
  );
  /** Entries that have no place in the bar of the phone. */
  protected readonly underMore = computed(() =>
    this.narrow() ? NAVIGATION.slice(IN_BOTTOM_BAR) : [],
  );
  private readonly active = NAVIGATION.slice(IN_BOTTOM_BAR).map(({ path }) =>
    isActive(path, inject(Router)),
  );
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
