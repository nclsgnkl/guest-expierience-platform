import { Component, inject, input, output, signal } from '@angular/core';

import { TextKey, TextService } from '../core/i18n/text.service';
import { Attempt, errorCode } from '../core/session/attempt';
import { SessionService } from '../core/session/session.service';

/** User and password, on the login page and in the dialog over an open page. */
@Component({
  selector: 'app-login-form',
  template: `
    <form class="form" (submit)="submit($event)">
      <label class="field">
        <span class="field__label">{{ t('login.user') }}</span>
        <input
          class="field__input"
          name="username"
          autocomplete="username"
          autocapitalize="none"
          spellcheck="false"
          required
          [value]="username()"
          [attr.cdkFocusInitial]="username() ? null : ''"
          (input)="typedUser.set(userOf($event))"
        />
      </label>
      @if (username() && typedUser() !== undefined && typedUser() !== username()) {
        <p class="hint">{{ t('again.otherUser') }}</p>
      }
      <label class="field">
        <span class="field__label">{{ t('login.password') }}</span>
        <input
          class="field__input"
          name="password"
          type="password"
          autocomplete="current-password"
          required
          [attr.cdkFocusInitial]="username() ? '' : null"
        />
      </label>
      <p class="problem" role="alert">
        @if (attempt.problem(); as problem) {
          {{ t(problem) }}
        }
      </p>
      <button
        type="submit"
        class="button button--primary"
        [disabled]="attempt.busy() || attempt.seconds() > 0"
      >
        @if (attempt.seconds() > 0) {
          {{ t('problem.wait', { time: attempt.waitTime() }) }}
        } @else {
          {{ t(submitLabel()) }}
        }
      </button>
    </form>
  `,
})
export class LoginFormComponent {
  private readonly session = inject(SessionService);
  protected readonly t = inject(TextService).t;

  readonly username = input('');
  readonly submitLabel = input<TextKey>('login.submit');
  readonly loggedIn = output();

  protected readonly typedUser = signal<string | undefined>(undefined);
  protected readonly attempt = new Attempt((error) => {
    if (errorCode(error) === 'second-factor-required') {
      return 'login.secondFactor';
    }
    // 400: no account can have such a name
    return error.status === 401 || error.status === 400 ? 'login.wrong' : undefined;
  });

  protected userOf(event: Event): string {
    return (event.target as HTMLInputElement).value.trim().toLowerCase();
  }

  /** Reads the fields themselves, because browsers fill in stored passwords without telling. */
  protected async submit(event: Event): Promise<void> {
    event.preventDefault();
    const form = event.target as HTMLFormElement;
    const field = (name: string) => form.elements.namedItem(name) as HTMLInputElement;
    const password = field('password').value;
    if (await this.attempt.run(() => this.session.login(field('username').value, password))) {
      this.loggedIn.emit();
    } else if (this.attempt.problem() === 'login.wrong') {
      field('password').value = '';
      field('password').focus();
    }
  }
}
