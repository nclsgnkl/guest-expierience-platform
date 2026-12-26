import { HttpErrorResponse, HttpResponse } from '@angular/common/http';
import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { MatDialog } from '@angular/material/dialog';
import { Router } from '@angular/router';
import { DeviceDto, ManagerDevicesService } from '@gxp/api-client';
import { firstValueFrom } from 'rxjs';

import { HouseStore } from '../core/house/house.store';
import { TextService } from '../core/i18n/text.service';
import { confirmed } from '../core/page/confirm.component';
import { FormAlertsComponent } from '../core/page/form-alerts.component';
import { FormState } from '../core/page/form-state';
import { PanelComponent } from '../core/page/panel.component';
import { SessionService } from '../core/session/session.service';
import { ScreenStateComponent } from './screen-state.component';

/** One paired screen: its name, and the way to be rid of it. */
@Component({
  selector: 'app-screen-editor',
  imports: [FormAlertsComponent, PanelComponent, ReactiveFormsModule, ScreenStateComponent],
  template: `
    <app-panel [name]="t('screen.title')" (closed)="close()">
      <form
        class="panel__form"
        novalidate
        [formGroup]="form"
        (submit)="$event.preventDefault(); save()"
      >
        <div class="panel__body form">
          <app-form-alerts
            [state]="state"
            outdated="screen.outdated"
            enteredSince="panel.enteredSince"
            (reload)="load()"
          />

          @if (state.ready() && stored(); as stored) {
            <div>
              <p class="room">{{ room() }}</p>
              <app-screen-state [screen]="stored.screen" [now]="stored.at" />
            </div>
            <div class="field">
              <label class="field__label" for="screen-name">{{ t('screen.name') }}</label>
              <input
                id="screen-name"
                class="field__input"
                formControlName="name"
                autocomplete="off"
                aria-describedby="screen-name-note"
                [attr.aria-invalid]="!!state.problems().name"
              />
              <span id="screen-name-note" class="field__note">
                @if (state.problems().name; as text) {
                  <span class="problem">{{ text }}</span>
                } @else {
                  {{ t('screen.nameNote') }}
                }
              </span>
            </div>
            <div class="panel__actions">
              <button type="button" class="button" [disabled]="state.busy()" (click)="revoke()">
                {{ t('screen.revoke') }}
              </button>
            </div>
          } @else if (state.busy()) {
            <p class="hint" role="status">{{ t('overview.loading') }}</p>
          }
        </div>

        <footer class="panel__foot">
          <button type="button" class="button button--plain panel__cancel" (click)="close()">
            {{ t('page.cancel') }}
          </button>
          <button
            type="submit"
            class="button button--primary"
            [disabled]="state.busy() || !state.ready()"
          >
            {{ t('page.save') }}
          </button>
        </footer>
      </form>
    </app-panel>
  `,
  styles: `
    .room {
      margin: 0;
      font-weight: 600;
      overflow-wrap: anywhere;
    }
  `,
})
export class ScreenEditorComponent {
  private readonly devices = inject(ManagerDevicesService);
  private readonly house = inject(HouseStore);
  private readonly session = inject(SessionService);
  private readonly router = inject(Router);
  private readonly dialogs = inject(MatDialog);
  protected readonly t = inject(TextService).t;

  /** From the address. */
  readonly id = input.required<string>();

  protected readonly form = inject(FormBuilder).nonNullable.group({ name: '' });
  protected readonly state = new FormState<{ name: string }, 'name'>(this.form, {
    name: 'screen',
    fields: ['name'],
    explain: (error) => (error.status === 404 ? 'screen.gone' : undefined),
  });
  /** As the box had it at that time, with the version that saving compares. */
  protected readonly stored = signal<
    { screen: DeviceDto; version: string | undefined; at: Date } | undefined
  >(undefined);
  protected readonly room = computed(() => {
    const { roomId, roomCode } = this.stored()!.screen;
    return this.house.current()?.rooms.find(({ id }) => id === roomId)?.displayName ?? roomCode;
  });

  constructor() {
    effect(() => {
      this.id();
      untracked(() => this.load());
    });
  }

  /** Also takes the current state after somebody else saved, in place of what was entered here. */
  protected async load(): Promise<void> {
    await this.state.run(async () => {
      const [answer] = await Promise.all([
        firstValueFrom(this.devices.getDevice(Number(this.id()), 'response')),
        this.house.load(),
      ]);
      if (answer.body!.revokedAt) {
        this.state.problem.set('screen.gone');
        return;
      }
      this.state.fill(this.store(answer));
    });
  }

  /** Keeps it as the box has it now. */
  private store({ body, headers }: HttpResponse<DeviceDto>): { name: string } {
    this.stored.set({
      screen: body!,
      version: headers.get('ETag') ?? undefined,
      at: this.session.now(),
    });
    return { name: body!.name };
  }

  protected async save(): Promise<void> {
    if (!this.state.changed()) {
      return this.close();
    }
    const name = this.form.getRawValue().name.trim();
    if (!name) {
      this.state.show({ name: this.t('screen.nameMissing') });
      return;
    }
    const { screen, version } = this.stored()!;
    const isDone = await this.state.save(async () =>
      this.store(
        await firstValueFrom(this.devices.renameDevice(screen.id!, { name }, version, 'response')),
      ),
    );
    if (isDone) {
      await this.close();
    }
  }

  protected async revoke(): Promise<void> {
    const { screen } = this.stored()!;
    if (
      !(await confirmed(this.dialogs, {
        title: this.t('screen.revokeTitle', { screen: screen.name }),
        text: this.t('screen.revokeText', { room: this.room() }),
        yes: this.t('screen.revoke'),
        no: this.t('page.cancel'),
      }))
    ) {
      return;
    }
    await this.state.run(async () => {
      try {
        await firstValueFrom(this.devices.revokeDevice(screen.id!));
      } catch (error) {
        // it went with its room
        if (!(error instanceof HttpErrorResponse) || error.status !== 404) {
          throw error;
        }
      }
      await this.done();
    });
  }

  protected close(): Promise<void> {
    // the closed editor is no page to go back to
    return this.router.navigate(['/rooms'], { replaceUrl: true }).then(() => undefined);
  }

  /** Nothing is unsaved any more. */
  private done(): Promise<void> {
    this.state.settle();
    return this.close();
  }
}
