import { Component, computed, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import {
  MAT_DIALOG_DATA,
  MatDialog,
  MatDialogModule,
  MatDialogRef,
} from '@angular/material/dialog';
import type { LanguageCode, MenuItemDefinitionDto } from '@gxp/api-client';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { firstValueFrom } from 'rxjs';

import { GUEST_ICONS, MENU_ICONS } from '../core/guest-app/guest-icons';
import { nameOf } from '../core/guest-app/sections';
import { LanguageSwitchComponent } from '../core/guest-texts/language-switch.component';
import { TextKey, TextService } from '../core/i18n/text.service';
import type { MenuDraft } from './menu.model';

interface Subject {
  readonly draft: MenuDraft;
  /** With the name and the icon to go back to. */
  readonly definition: MenuItemDefinitionDto;
  /** What the way back says. */
  readonly back: TextKey;
}
type Answer = Pick<MenuDraft, 'names' | 'icon'>;

/** The name and the icon of a section in the menu of the guests. */
@Component({
  selector: 'app-menu-name',
  imports: [LanguageSwitchComponent, MatDialogModule, NgIcon, ReactiveFormsModule],
  template: `
    <form class="dialog" novalidate [formGroup]="form" (submit)="$event.preventDefault(); take()">
      <h2 mat-dialog-title class="dialog__title">
        {{ t('menu.nameOf', { name: standard(shown()) }) }}
      </h2>
      <div class="form">
        <app-language-switch class="language" [(language)]="language" />
        <div class="field">
          <label class="field__label" for="menu-name">{{ t('menu.name') }}</label>
          @for (code of [language()]; track code) {
            <input
              id="menu-name"
              class="field__input"
              autocomplete="off"
              [lang]="code"
              [formControl]="form.controls.names.controls[code]"
              [placeholder]="standard(code)"
              aria-describedby="menu-name-note"
            />
          }
          <span id="menu-name-note" class="field__note">
            {{ t('menu.nameNote', { name: standard(language()) }) }}
          </span>
        </div>
        <fieldset class="icons">
          <legend class="field__label">{{ t('menu.icon') }}</legend>
          @for (icon of icons; track icon.name) {
            <label class="icon" [title]="t(icon.label)">
              <input
                type="radio"
                formControlName="icon"
                [value]="icon.name"
                [attr.aria-label]="t(icon.label)"
              />
              <ng-icon [name]="icon.name" size="1.5rem" aria-hidden="true" />
            </label>
          }
        </fieldset>
      </div>
      <button type="button" class="button button--plain reset" (click)="reset()">
        {{ t(subject.back) }}
      </button>
      <div class="dialog__actions">
        <button type="button" class="button" mat-dialog-close>{{ t('page.cancel') }}</button>
        <button type="submit" class="button button--primary">{{ t('page.take') }}</button>
      </div>
    </form>
  `,
  styles: `
    .language {
      justify-self: start;
    }

    .icons {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(var(--size-target), 1fr));
      gap: 0.25rem;
      margin: 0;
      padding: 0;
      border: 0;
    }

    .icons legend {
      margin-bottom: 0.375rem;
      padding: 0;
    }

    .icon {
      position: relative;
      display: grid;
      place-items: center;
      height: var(--size-target);
      border: 1px solid transparent;
      border-radius: 0.5rem;
      cursor: pointer;
    }

    .icon input {
      position: absolute;
      inset: 0;
      margin: 0;
      opacity: 0;
      cursor: pointer;
    }

    .icon:hover {
      border-color: var(--color-line);
    }

    .icon:has(:checked) {
      border-color: var(--color-accent);
      color: var(--color-accent);
      background: var(--color-accent-tint);
    }

    .icon:has(:focus-visible) {
      outline: 2px solid var(--color-accent);
      outline-offset: 2px;
    }

    .reset {
      margin: 0.5rem 0;
      padding-inline: 0;
    }
  `,
  viewProviders: [provideIcons(GUEST_ICONS)],
})
export class MenuNameComponent {
  protected readonly subject = inject<Subject>(MAT_DIALOG_DATA);
  private readonly dialog = inject<MatDialogRef<MenuNameComponent, Answer>>(MatDialogRef);
  private readonly texts = inject(TextService);
  protected readonly t = this.texts.t;
  protected readonly shown = computed(() => this.texts.language());
  protected readonly language = signal<LanguageCode>(this.texts.language());

  private readonly standardIcon = this.subject.definition.defaultIcon;
  /** The one of the catalogue first. */
  protected readonly icons = [
    ...MENU_ICONS.filter(({ name }) => name === this.standardIcon),
    ...MENU_ICONS.filter(({ name }) => name !== this.standardIcon),
  ];
  protected readonly form = inject(NonNullableFormBuilder).group({
    names: inject(NonNullableFormBuilder).group({ ...this.subject.draft.names }),
    icon: this.subject.draft.icon || this.standardIcon,
  });

  protected standard(language: LanguageCode): string {
    return nameOf(this.subject.definition, undefined, language);
  }

  protected reset(): void {
    this.form.setValue({ names: { de: '', en: '' }, icon: this.standardIcon });
  }

  protected take(): void {
    const { names, icon } = this.form.getRawValue();
    const own = (language: LanguageCode) => {
      const name = names[language].trim();
      return name === this.standard(language) ? '' : name;
    };
    this.dialog.close({
      names: { de: own('de'), en: own('en') },
      icon: icon === this.standardIcon ? '' : icon,
    });
  }
}

/** What somebody chose; undefined when they closed it. */
export function askForName(dialogs: MatDialog, subject: Subject): Promise<Answer | undefined> {
  const dialog = dialogs.open<MenuNameComponent, Subject, Answer>(MenuNameComponent, {
    data: subject,
    panelClass: 'sheet',
    autoFocus: '#menu-name',
  });
  return firstValueFrom(dialog.afterClosed());
}
