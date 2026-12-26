import { Component, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import { ManagerModuleWlanService, WlanModuleContentDto } from '@gxp/api-client';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { phosphorEye, phosphorEyeSlash } from '@ng-icons/phosphor-icons/regular';

import {
  GuestTextFieldComponent,
  LANGUAGE_TEXTS,
  LanguageCode,
  LanguageSwitchComponent,
  LocalizedText,
  ModuleEdit,
  ModulePageComponent,
  PLACEHOLDERS,
  Problems,
  PropertyDto,
  TextService,
  localized,
  moduleTexts,
  textProblems,
  written,
} from '../../core/modules/module-api';
import { WLAN_TEXTS } from './wlan.texts';

interface WlanForm {
  ssid: string;
  security: WlanModuleContentDto['security'];
  password: string;
  hidden: boolean;
  note: LocalizedText;
}
type Field = 'ssid' | 'password' | `note.${LanguageCode}`;

/** As the box takes them: a Wi-Fi counts bytes, not letters. */
const MAX_SSID_BYTES = 32;
const MIN_PASSWORD = 8;
const MAX_PASSWORD_BYTES = 63;
const MAX_NOTE = 240;

/** The Wi-Fi of the guests. */
@Component({
  selector: 'app-wlan',
  imports: [
    GuestTextFieldComponent,
    LanguageSwitchComponent,
    ModulePageComponent,
    NgIcon,
    ReactiveFormsModule,
  ],
  templateUrl: './wlan.component.html',
  styleUrl: './wlan.component.css',
  viewProviders: [provideIcons({ phosphorEye, phosphorEyeSlash })],
})
export class WlanComponent {
  private readonly api = inject(ManagerModuleWlanService);
  private readonly builder = inject(NonNullableFormBuilder);
  private readonly appText = inject(TextService).t;
  protected readonly t = moduleTexts(WLAN_TEXTS);
  protected readonly placeholders = PLACEHOLDERS;
  protected readonly maxNote = MAX_NOTE;

  protected readonly form = this.builder.group({
    ssid: '',
    security: 'WPA' as WlanForm['security'],
    password: '',
    hidden: false,
    note: this.builder.group({ de: '', en: '' }),
  });
  protected readonly edit = new ModuleEdit<WlanModuleContentDto, WlanForm, Field>({
    key: 'wlan',
    form: this.form,
    fields: ['ssid', 'password', 'note.de', 'note.en'],
    read: () => this.api.getWlanModuleContent('response'),
    write: (content, version) => this.api.updateWlanModuleContent(content, version, 'response'),
    empty: { ssid: '', security: 'WPA', hidden: false },
    valuesOf: ({ ssid, security, password, hidden, note }) => ({
      ssid,
      security,
      password: password ?? '',
      hidden,
      note: localized(note),
    }),
    contentOf: ({ ssid, security, password, hidden, note }) => ({
      ssid,
      security,
      ...(security === 'WPA' ? { password } : {}),
      hidden,
      note: written(note),
    }),
    check: (values, property) => this.check(values, property),
    stored: () => this.shown.set(false),
  });
  protected readonly shown = signal(false);
  /**
   * The browser doesn't offer to keep what is no password field, so the dots come from the style
   * sheet. One that cannot draw them gets a password field all the same.
   */
  protected readonly canMask = globalThis.CSS?.supports?.('-webkit-text-security', 'disc') ?? false;

  protected noteLabel(): string {
    return this.t('noteIn', { language: this.appText(LANGUAGE_TEXTS[this.edit.language()]) });
  }

  protected hasOuterSpace(text: string): boolean {
    return text !== text.trim();
  }

  private check(values: WlanForm, { mainLanguage }: PropertyDto): Problems<Field> {
    const { ssid, security, password, note } = values;
    const problems: Problems<Field> = textProblems(
      'note',
      note,
      { mainLanguage, placeholders: PLACEHOLDERS, max: MAX_NOTE, optional: true },
      this.appText,
    );
    if (!ssid) {
      problems.ssid = this.t('ssidMissing');
    } else if (bytesOf(ssid) > MAX_SSID_BYTES) {
      problems.ssid = this.t('ssidLong');
    }
    if (security === 'WPA') {
      if (!password) {
        problems.password = this.t('passwordMissing');
      } else if (password.length < MIN_PASSWORD) {
        problems.password = this.t('passwordShort');
      } else if (bytesOf(password) > MAX_PASSWORD_BYTES) {
        problems.password = this.t('passwordLong');
      }
    }
    return problems;
  }
}

function bytesOf(text: string): number {
  return new TextEncoder().encode(text).length;
}
