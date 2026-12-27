import { NgTemplateOutlet } from '@angular/common';
import { Component, TemplateRef, computed, contentChild, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ManagerMenuService } from '@gxp/api-client';
import { NgIcon } from '@ng-icons/core';
import { firstValueFrom } from 'rxjs';

import { PreviewButtonComponent } from '../../preview/preview-button.component';
import { sectionsOf } from '../guest-app/sections';
import { TextService } from '../i18n/text.service';
import { FormAlertsComponent } from '../page/form-alerts.component';
import { Reading } from '../page/reading';
import { SaveBarComponent } from '../page/save-bar.component';
import type { EditedModule } from './module-edit';
import { EDITORS } from './module-editor';

/**
 * The page around what a module has to edit: its name, whether guests have it in their menu, the
 * preview, what went wrong, and saving. The fields stand in an `ng-template` inside of it, which
 * shows as soon as there is something to edit.
 */
@Component({
  selector: 'app-module-page',
  imports: [
    FormAlertsComponent,
    NgIcon,
    NgTemplateOutlet,
    PreviewButtonComponent,
    RouterLink,
    SaveBarComponent,
  ],
  template: `
    @let page = edit();
    <header class="head">
      <h1>{{ name() }}</h1>
      <app-preview-button />
    </header>

    <div role="status">
      @if (section(); as section) {
        @if (section.on) {
          <p class="hint place">
            {{ t('module.inMenu', { name: section.name }) }}
            <a class="link" routerLink="/menu">{{ t('module.changeMenu') }}</a>
          </p>
        } @else {
          <p class="notice notice--info">
            <ng-icon name="phosphorInfo" size="1.25rem" aria-hidden="true" />
            <span>{{ t('module.notInMenu') }}</span>
            <a class="button button--plain" routerLink="/menu">{{ t('home.toMenu') }}</a>
          </p>
        }
      }
    </div>

    <app-form-alerts
      [state]="page.state"
      [outdated]="page.merges ? 'module.outdatedMerges' : 'module.outdated'"
      (reload)="page.load()"
    />

    @if (page.unreadable()) {
      <p class="notice notice--warning" role="alert">
        <ng-icon name="phosphorWarning" size="1.25rem" aria-hidden="true" />
        <span>{{ t('module.unreadable') }}</span>
        <button type="button" class="button button--plain" (click)="page.startOver()">
          {{ t('module.startOver') }}
        </button>
      </p>
    } @else if (page.stored()) {
      <form novalidate (submit)="$event.preventDefault(); page.save()">
        @if (intro(); as text) {
          <p class="intro">{{ text }}</p>
        }
        <div class="form fields">
          <ng-container [ngTemplateOutlet]="fields()" />
        </div>
        <app-save-bar
          [changed]="page.state.changed()"
          [saved]="page.saved()"
          [busy]="page.state.busy()"
          (undo)="page.undo()"
        />
      </form>
    } @else if (page.state.busy()) {
      <p class="hint" role="status">{{ t('overview.loading') }}</p>
    } @else {
      <button type="button" class="button retry" (click)="page.load()">
        {{ t('overview.retry') }}
      </button>
    }
  `,
  styles: `
    :host,
    :host > form {
      display: flex;
      flex: 1;
      flex-direction: column;
    }

    .head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
      margin-bottom: 0.5rem;
    }

    .place {
      display: flex;
      flex-wrap: wrap;
      align-items: baseline;
      column-gap: 0.75rem;
      margin-bottom: 0.75rem;
      overflow-wrap: anywhere;
    }

    .notice {
      max-width: 47.5rem;
    }

    .intro {
      max-width: 40rem;
      margin: 0 0 1.25rem;
    }

    .fields {
      gap: 1.25rem;
      max-width: 35rem;
      margin-bottom: 2rem;
    }

    :host(.wide) .fields {
      max-width: 47.5rem;
    }

    .retry {
      align-self: start;
    }
  `,
})
export class ModulePageComponent {
  readonly edit = input.required<EditedModule>();
  readonly intro = input<string>();
  protected readonly fields = contentChild.required<TemplateRef<unknown>>(TemplateRef);

  private readonly texts = inject(TextService);
  protected readonly t = this.texts.t;
  private readonly editors = inject(EDITORS);
  private readonly menu = inject(ManagerMenuService);
  private readonly reading = new Reading(async () => {
    const [catalogue, config] = await Promise.all([
      firstValueFrom(this.menu.getMenuCatalogue()),
      firstValueFrom(this.menu.getMenuConfig()),
    ]);
    return { catalogue, config };
  });

  protected readonly name = computed(
    () => this.editors.find(({ key }) => key === this.edit().key)?.name[this.texts.language()],
  );
  /**
   * All sections as the menu of the property has them; a module that points to others names them
   * so. Undefined until it is known, and when the box doesn't say.
   */
  readonly sections = computed(() => {
    const read = this.reading.current()?.value;
    return read && sectionsOf(read.catalogue, read.config, this.texts.language());
  });
  protected readonly section = computed(() => this.sections()?.get(this.edit().key));
}
