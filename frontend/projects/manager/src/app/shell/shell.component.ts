import { Component, computed, inject } from '@angular/core';
import { MatMenuModule } from '@angular/material/menu';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { NgIcon } from '@ng-icons/core';

import { LANGUAGES, TextService } from '../core/i18n/text.service';
import { NAVIGATION } from './navigation';

/** The frame around every page: a side bar on the PC, the same as a bottom bar on the phone. */
@Component({
  selector: 'app-shell',
  imports: [MatMenuModule, NgIcon, RouterLink, RouterLinkActive, RouterOutlet],
  templateUrl: './shell.component.html',
  styleUrl: './shell.component.css',
})
export class ShellComponent {
  protected readonly texts = inject(TextService);
  protected readonly t = this.texts.t;
  protected readonly navigation = NAVIGATION;
  protected readonly languages = LANGUAGES;
  protected readonly languageName = computed(
    () => LANGUAGES.find(({ code }) => code === this.texts.language())?.name,
  );
}
