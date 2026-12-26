import { DOCUMENT, DestroyRef, Injectable, inject } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import type { CanDeactivateFn } from '@angular/router';

import { TextService } from '../i18n/text.service';
import { confirmed } from './confirm.component';

/** Asks before somebody leaves what is not saved yet. */
@Injectable({ providedIn: 'root' })
export class UnsavedChanges {
  private readonly dialogs = inject(MatDialog);
  private readonly t = inject(TextService).t;
  private readonly forms = new Set<() => boolean>();

  constructor() {
    // for a reload or a closed tab; the browser asks in its own words
    inject(DOCUMENT).defaultView?.addEventListener('beforeunload', (event) => {
      if (this.any()) {
        event.preventDefault();
      }
    });
  }

  /** For the constructor of a page with a form. */
  watch(changed: () => boolean): void {
    this.forms.add(changed);
    inject(DestroyRef).onDestroy(() => this.forms.delete(changed));
  }

  async mayLeave(): Promise<boolean> {
    return (
      !this.any() ||
      confirmed(this.dialogs, {
        title: this.t('unsaved.title'),
        text: this.t('unsaved.text'),
        yes: this.t('unsaved.leave'),
        no: this.t('unsaved.stay'),
      })
    );
  }

  private any(): boolean {
    return [...this.forms].some((changed) => changed());
  }
}

/** On the route of every page with a form. */
export const askBeforeLeaving: CanDeactivateFn<unknown> = () => inject(UnsavedChanges).mayLeave();
