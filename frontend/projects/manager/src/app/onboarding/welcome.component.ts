import { Component, computed, inject } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { NgIcon } from '@ng-icons/core';
import {
  phosphorCompass,
  phosphorFlagCheckered,
  phosphorHouseLine,
  phosphorLayout,
} from '@ng-icons/phosphor-icons/regular';

import { TextService } from '../core/i18n/text.service';
import { EDITORS } from '../core/modules/module-editor';
import { ChangePasswordComponent } from '../session/change-password.component';
import { Onboarding } from './onboarding';
import { GROUP_TEXTS, SetupGroup } from './steps';

/** Opens by itself on a box that is new, and says what the setup is about. */
@Component({
  selector: 'app-welcome',
  imports: [NgIcon],
  templateUrl: './welcome.component.html',
  styleUrl: './welcome.component.css',
})
export class WelcomeComponent {
  private readonly dialogs = inject(MatDialog);
  private readonly editors = inject(EDITORS);
  private readonly texts = inject(TextService);
  protected readonly onboarding = inject(Onboarding);
  protected readonly t = this.texts.t;

  protected readonly parts = computed(() => {
    const sections = this.editors.map(({ name }) => name[this.texts.language()]).join(', ');
    const parts: readonly { group: SetupGroup; icon: string; about: string }[] = [
      { group: 'house', icon: phosphorHouseLine, about: this.t('welcome.house') },
      { group: 'sections', icon: phosphorCompass, about: sections },
      { group: 'guestScreen', icon: phosphorLayout, about: this.t('welcome.guestScreen') },
      { group: 'start', icon: phosphorFlagCheckered, about: this.t('welcome.start') },
    ];
    return parts.map((part) => ({ ...part, name: this.t(GROUP_TEXTS[part.group]) }));
  });

  protected changePassword(): void {
    this.dialogs.open(ChangePasswordComponent, { panelClass: 'sheet' });
  }
}
