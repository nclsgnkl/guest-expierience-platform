import { Component, inject, signal } from '@angular/core';
import { MatDialogModule } from '@angular/material/dialog';

import { TextKey, TextService } from '../core/i18n/text.service';
import { Attempt, errorCode } from '../core/session/attempt';
import { SessionService } from '../core/session/session.service';

const SHORTEST = 8;
type Field = 'current' | 'next' | 'repeat';

@Component({
  selector: 'app-change-password',
  imports: [MatDialogModule],
  template: `
    <div class="dialog">
      <h2 mat-dialog-title class="dialog__title">{{ t('password.title') }}</h2>
      @if (done()) {
        <p class="dialog__text" role="status">{{ t('password.done') }}</p>
        <button type="button" class="button button--primary" mat-dialog-close>
          {{ t('password.close') }}
        </button>
      } @else {
        <form class="form" novalidate (submit)="submit($event)">
          <!-- so that the browser stores the new password for the right account -->
          <input
            hidden
            name="username"
            autocomplete="username"
            readonly
            [value]="session.user() ?? ''"
          />
          @for (field of fields; track field.name) {
            <label class="field">
              <span class="field__label">{{ t(field.label) }}</span>
              <input
                class="field__input"
                type="password"
                [name]="field.name"
                [autocomplete]="field.name === 'current' ? 'current-password' : 'new-password'"
                [attr.aria-invalid]="wrong()?.field === field.name"
                [attr.aria-describedby]="'password-' + field.name"
              />
              <span class="field__note" [id]="'password-' + field.name">
                @if (wrong()?.field === field.name) {
                  <span class="problem">{{ t(wrong()!.text) }}</span>
                } @else if (field.name === 'next') {
                  {{ t('password.rule') }}
                }
              </span>
            </label>
          }
          <p class="problem" role="alert">
            @if (attempt.problem(); as problem) {
              @if (problem !== 'password.wrong') {
                {{ t(problem) }}
              }
            }
          </p>
          <div class="dialog__actions">
            <button type="button" class="button" mat-dialog-close>
              {{ t('password.cancel') }}
            </button>
            <button
              type="submit"
              class="button button--primary"
              [disabled]="attempt.busy() || attempt.seconds() > 0"
            >
              @if (attempt.seconds() > 0) {
                {{ t('problem.wait', { time: attempt.waitTime() }) }}
              } @else {
                {{ t('password.submit') }}
              }
            </button>
          </div>
        </form>
      }
    </div>
  `,
})
export class ChangePasswordComponent {
  protected readonly session = inject(SessionService);
  protected readonly t = inject(TextService).t;

  protected readonly fields: readonly { name: Field; label: TextKey }[] = [
    { name: 'current', label: 'password.current' },
    { name: 'next', label: 'password.next' },
    { name: 'repeat', label: 'password.repeat' },
  ];
  protected readonly wrong = signal<{ field: Field; text: TextKey } | undefined>(undefined);
  protected readonly done = signal(false);
  protected readonly attempt = new Attempt((error) =>
    errorCode(error) === 'current-password-mismatch' ? 'password.wrong' : undefined,
  );

  protected async submit(event: Event): Promise<void> {
    event.preventDefault();
    const form = event.target as HTMLFormElement;
    const input = (name: Field) => form.elements.namedItem(name) as HTMLInputElement;
    const point = (field: Field, text: TextKey) => {
      this.wrong.set({ field, text });
      input(field).focus();
    };
    const next = input('next').value;
    this.wrong.set(undefined);
    if (next.length < SHORTEST) {
      point('next', 'password.short');
    } else if (next !== input('repeat').value) {
      point('repeat', 'password.differs');
    } else if (
      await this.attempt.run(() => this.session.changePassword(input('current').value, next))
    ) {
      this.done.set(true);
    } else if (this.attempt.problem() === 'password.wrong') {
      point('current', 'password.wrong');
    }
  }
}
