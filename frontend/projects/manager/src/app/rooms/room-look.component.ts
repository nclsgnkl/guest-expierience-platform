import type { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject } from '@angular/core';
import { FormBuilder, FormControl, ReactiveFormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import type { RoomDto } from '@gxp/api-client';

import { HouseStore } from '../core/house/house.store';
import { offeredStart, startChoices } from '../core/house/start-choices';
import { TextKey, TextService } from '../core/i18n/text.service';
import { ImageFieldComponent } from '../core/images/image-field.component';
import { FormAlertsComponent } from '../core/page/form-alerts.component';
import { FormState, Problems, detailsOf } from '../core/page/form-state';
import { PanelComponent } from '../core/page/panel.component';
import { RoomSettings } from '../core/rooms/room-settings';
import { errorCode } from '../core/session/attempt';

interface LookForm {
  /** Empty: like the property. */
  language: string;
  appearance: string;
  /** Null: that of the property. */
  artwork: number | null;
}

/** The fields of the box's errors that are named differently here. */
const FIELDS: Record<string, keyof LookForm> = {
  defaultLanguage: 'language',
  defaultAppearance: 'appearance',
  artworkAssetId: 'artwork',
};

/** With which picture, language and appearance the screen of one room begins. */
@Component({
  selector: 'app-room-look',
  imports: [FormAlertsComponent, ImageFieldComponent, PanelComponent, ReactiveFormsModule],
  template: `
    <app-panel [name]="t('deviation.lookPage')" (closed)="close()">
      <form
        class="panel__form"
        novalidate
        [formGroup]="form"
        (submit)="$event.preventDefault(); save()"
      >
        <div class="panel__body form">
          <app-form-alerts
            [state]="state"
            outdated="room.outdated"
            enteredSince="panel.enteredSince"
            (reload)="load()"
          />

          @if (state.ready()) {
            <p class="hint note">{{ t('room.lookNote', { room: name() }) }}</p>
            <app-image-field
              name="look-artwork"
              formControlName="artwork"
              kind="ARTWORK"
              label="room.artwork"
              choose="room.chooseArtwork"
              hint="greeting.artworkHint"
              [none]="houseArtwork() ? 'room.artworkLikeHouse' : 'greeting.noArtwork'"
              remove="room.artworkLikeHouse"
              [fallback]="houseArtwork()"
              [problem]="state.problems().artwork"
            />

            @for (choice of choices(); track choice.name) {
              <div class="field">
                <label class="field__label" [for]="'look-' + choice.name">{{
                  t(choice.label)
                }}</label>
                <select
                  class="field__input"
                  [id]="'look-' + choice.name"
                  [formControlName]="choice.name"
                  [attr.aria-describedby]="'look-' + choice.name + '-note'"
                  [attr.aria-invalid]="!!state.problems()[choice.name]"
                >
                  @for (option of choice.options; track option.value) {
                    <option [value]="option.value">{{ option.text }}</option>
                  }
                </select>
                <span [id]="'look-' + choice.name + '-note'" class="field__note"
                  ><span class="problem">{{ state.problems()[choice.name] }}</span></span
                >
              </div>
            }
            <p class="field__note hint">{{ t('room.startNote') }}</p>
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
    .note {
      overflow-wrap: anywhere;
    }
  `,
})
export class RoomLookComponent {
  private readonly house = inject(HouseStore);
  private readonly router = inject(Router);
  private readonly stored = inject(RoomSettings).room(
    Number(inject(ActivatedRoute).snapshot.paramMap.get('id')),
  );
  protected readonly t = inject(TextService).t;

  protected readonly form = inject(FormBuilder).nonNullable.group({
    language: '',
    appearance: '',
    artwork: new FormControl<number | null>(null),
  });
  protected readonly state = new FormState<LookForm, keyof LookForm>(this.form, {
    name: 'look',
    fields: ['artwork', 'language', 'appearance'],
    explain: (error) => this.explain(error),
  });
  protected readonly name = computed(() => this.stored.current()!.value.displayName);
  protected readonly houseArtwork = computed(() => this.house.current()?.property.artworkAssetId);
  protected readonly choices = computed(() => {
    const { property } = this.house.current()!;
    const above = { language: property.mainLanguage, appearance: property.defaultAppearance };
    return startChoices(property, above, 'room.likeHouse', this.t);
  });

  constructor() {
    void this.load();
  }

  /** Also takes the current state after somebody else saved, in place of what was entered here. */
  protected load(): Promise<void> {
    return this.state.run(async () => {
      await Promise.all([this.stored.load(), this.house.load()]);
      this.state.fill(this.storedForm());
    });
  }

  private storedForm(): LookForm {
    const room = this.stored.current()!.value;
    return {
      artwork: room.artworkAssetId ?? null,
      ...offeredStart(this.house.current()!.property, {
        language: room.defaultLanguage,
        appearance: room.defaultAppearance,
      }),
    };
  }

  protected async save(): Promise<void> {
    if (!this.state.changed()) {
      return this.close();
    }
    const { artwork, language, appearance } = this.form.getRawValue();
    const isDone = await this.state.save(async () => {
      await this.stored.save({
        // with what this page doesn't show
        ...this.stored.current()!.value,
        artworkAssetId: artwork ?? undefined,
        defaultLanguage: (language || undefined) as RoomDto['defaultLanguage'],
        defaultAppearance: (appearance || undefined) as RoomDto['defaultAppearance'],
      });
      return this.storedForm();
    });
    if (isDone) {
      await this.close();
    }
  }

  protected close(): Promise<void> {
    // the closed editor is no page to go back to
    return this.router.navigate(['/rooms'], { replaceUrl: true }).then(() => undefined);
  }

  private explain(error: HttpErrorResponse): TextKey | Problems<keyof LookForm> {
    if (error.status === 404) {
      return 'room.gone';
    }
    const text = errorCode(error) === 'unknown-asset' ? 'image.gone' : 'field.refused';
    return Object.fromEntries(
      detailsOf(error)
        .map(({ field }) => FIELDS[field ?? ''])
        .filter((field) => field)
        .map((field) => [field, this.t(text)]),
    );
  }
}
