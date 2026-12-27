import { Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { NgIcon } from '@ng-icons/core';

import { LANGUAGES, TextService } from '../core/i18n/text.service';
import { SessionService } from '../core/session/session.service';
import { FactoryReset } from '../factory-reset/factory-reset';
import { LoginFormComponent } from './login-form.component';

@Component({
  selector: 'app-login-page',
  imports: [LoginFormComponent, NgIcon, RouterLink],
  template: `
    <main class="login">
      <p class="login__app">{{ t('app.name') }}</p>
      <h1>{{ t('login.title') }}</h1>
      @if (afterRestart()) {
        <p class="notice notice--info login__notice">
          <ng-icon name="phosphorInfo" size="1.25rem" aria-hidden="true" />
          <span>{{ t('reset.restarted') }}</span>
        </p>
      }
      <app-login-form />
      <details>
        <summary>{{ t('login.forgotten') }}</summary>
        <p class="hint">{{ t('login.forgottenHelp') }}</p>
      </details>
      <a class="link" routerLink="/certificate">{{ t('login.certificate') }}</a>
      <div class="login__languages" role="group" [attr.aria-label]="t('account.language')">
        @for (language of languages; track language.code) {
          <button
            type="button"
            class="button button--plain"
            [attr.lang]="language.code"
            [attr.aria-pressed]="language.code === texts.language()"
            (click)="texts.choose(language.code)"
          >
            {{ language.name }}
          </button>
        }
      </div>
    </main>
  `,
  styles: `
    .login {
      display: grid;
      gap: 1rem;
      max-width: 24rem;
      margin: 0 auto;
      padding: 15dvh 1.25rem 2rem;
    }

    .login__app {
      margin: 0 0 -0.75rem;
      color: var(--color-text-muted);
    }

    .login__notice {
      margin: 0;
    }

    .login__languages {
      display: flex;
      gap: 0.5rem;
      margin-inline-start: -1rem;
    }

    .login__languages [aria-pressed='false'] {
      color: var(--color-text-muted);
      font-weight: 400;
    }

    summary {
      min-height: var(--size-target);
      align-content: center;
      color: var(--color-accent);
      font-weight: 600;
      cursor: pointer;
    }

    details .hint {
      margin: 0 0 0.5rem;
    }
  `,
})
export class LoginPageComponent {
  private readonly session = inject(SessionService);
  private readonly reset = inject(FactoryReset);
  protected readonly texts = inject(TextService);
  protected readonly t = this.texts.t;
  protected readonly languages = LANGUAGES;
  /** Only until the first login: whoever logs out later knows. */
  protected readonly afterRestart = computed(
    () => this.reset.restarted && this.session.logins() === 0,
  );
}
