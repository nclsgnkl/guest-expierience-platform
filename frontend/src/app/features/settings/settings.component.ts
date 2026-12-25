import { Component, computed, inject } from '@angular/core';
import { NgIcon } from '@ng-icons/core';

import { PropertyContentService } from '../../core/content/property-content.service';
import type { AppearanceMode } from '../../core/content/property.model';
import { TranslationService } from '../../core/i18n/translation.service';
import { PreferencesService } from '../../core/preferences/preferences.service';
import {
  SettingChoiceComponent,
  type SettingChoiceOption,
} from './setting-choice/setting-choice.component';

/**
 * The `/einstellungen` screen: both settings, every option visible at once, no
 * dropdown.
 *
 * **No Figma design exists for this screen and none was requested**
 * (02-design.md §9). Every value it uses is composed from existing tokens and
 * `docs/design/design-sheet.md`'s conventions — nothing here may be cited as
 * an extracted spec. If it is ever drawn, that becomes authoritative.
 *
 * It reads and writes exactly the signals the status bar does, so REQ-117's
 * "changing one is reflected in the other" needs no wiring at all: there is
 * only one piece of state.
 */
@Component({
  selector: 'app-settings',
  imports: [NgIcon, SettingChoiceComponent],
  templateUrl: './settings.component.html',
  styleUrl: './settings.component.css',
})
export class SettingsComponent {
  private readonly content = inject(PropertyContentService);
  private readonly preferences = inject(PreferencesService);

  protected readonly t = inject(TranslationService).t;

  protected readonly language = this.preferences.language;
  protected readonly theme = this.preferences.resolvedTheme;

  /** Endonyms from the property config — a language's own name, untranslated. */
  protected readonly languageOptions = computed<SettingChoiceOption[]>(() =>
    this.content.settingsConfig().languages.map((option) => ({
      value: option.code,
      label: option.label,
    })),
  );

  protected readonly offersSystem = computed(() =>
    this.content.settingsConfig().appearances.some((option) => option.mode === 'system'),
  );

  /** The guest's choice outlasts the offer: withdrawn, `system` must not lock the buttons. */
  protected readonly followsSystem = computed(
    () => this.offersSystem() && this.preferences.appearance() === 'system',
  );

  /** `system` is the checkbox beside them. */
  protected readonly appearanceOptions = computed<SettingChoiceOption[]>(() =>
    this.content
      .settingsConfig()
      .appearances.filter((option) => option.mode !== 'system')
      .map((option) => ({
        value: option.mode,
        label: this.t(`appearance.${option.mode}`),
        icon: option.icon,
      })),
  );

  protected chooseLanguage(code: string): void {
    this.preferences.setLanguage(code);
  }

  protected chooseAppearance(mode: string): void {
    // Built from a configured `AppearanceMode` above, and re-validated inside
    // `setAppearance()` regardless — nothing here is trusted.
    this.preferences.setAppearance(mode as AppearanceMode);
  }

  /** Off, the theme on screen stays, unless the property does not offer it. */
  protected toggleSystem(): void {
    if (!this.followsSystem()) {
      this.preferences.setAppearance('system');
      return;
    }
    const offered = this.appearanceOptions().map((option) => option.value);
    const next = offered.includes(this.theme()) ? this.theme() : offered[0];
    if (next) {
      this.chooseAppearance(next);
    }
  }
}
