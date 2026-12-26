import { Component, computed, inject } from '@angular/core';
import { MatDialogModule } from '@angular/material/dialog';

import { TextService } from '../core/i18n/text.service';
import { SessionService } from '../core/session/session.service';
import { LoginFormComponent } from './login-form.component';

/** The login over the open page after the session has ended; `App` opens and closes it. */
@Component({
  selector: 'app-login-again',
  imports: [LoginFormComponent, MatDialogModule],
  template: `
    <div class="dialog">
      <h2 mat-dialog-title class="dialog__title">{{ t('again.title') }}</h2>
      <p class="dialog__text">{{ reason() }} {{ kept() }}</p>
      <app-login-form
        [username]="session.user() ?? ''"
        [submitLabel]="session.changeWaiting() ? 'again.submitAndSave' : 'login.submit'"
      />
    </div>
  `,
})
export class LoginAgainComponent {
  protected readonly session = inject(SessionService);
  protected readonly t = inject(TextService).t;

  protected readonly reason = computed(() => {
    const end = this.session.end();
    return end === 'idle'
      ? this.t('again.idle', { minutes: this.session.idleMinutes })
      : this.t(end === 'changed' ? 'again.changed' : 'again.ended');
  });
  protected readonly kept = computed(() =>
    this.t(this.session.changeWaiting() ? 'again.keptAndSaved' : 'again.kept'),
  );
}
