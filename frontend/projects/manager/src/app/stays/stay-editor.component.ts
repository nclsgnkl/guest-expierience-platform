import { HttpErrorResponse, HttpResponse } from '@angular/common/http';
import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { FormBuilder, FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatDialog } from '@angular/material/dialog';
import { Router } from '@angular/router';
import { ApiErrorDetail, ManagerStaysService, StayDto } from '@gxp/api-client';
import { firstValueFrom } from 'rxjs';

import { HouseStore } from '../core/house/house.store';
import { offeredStart, startChoices } from '../core/house/start-choices';
import { TextKey, TextService } from '../core/i18n/text.service';
import { confirmed } from '../core/page/confirm.component';
import { FormAlertsComponent } from '../core/page/form-alerts.component';
import { FormState, Problems, detailsOf } from '../core/page/form-state';
import { PanelComponent } from '../core/page/panel.component';
import { errorCode } from '../core/session/attempt';
import { SessionService } from '../core/session/session.service';
import { isHere, visitOf } from '../core/stays/visit';
import type { Day } from '../core/time/days';
import { HOUSE_DATES } from '../core/time/house-date-adapter';
import { clockTyped } from '../core/time/typed';
import { StayField, StayForm, formOf, stayOf } from './stay-form';

/** The fields of the box's errors that are named differently here. */
const FIELDS: Record<string, StayField> = {
  roomId: 'roomId',
  displayName: 'guest',
  checkIn: 'arrival',
  checkOut: 'departure',
  language: 'language',
  appearance: 'appearance',
};

/** In the order of the page, for the first one with a problem. */
const ORDER: readonly StayField[] = [
  'roomId',
  'guest',
  'arrival',
  'arrivalTime',
  'departure',
  'departureTime',
  'language',
  'appearance',
];

/** One stay, new or stored. */
@Component({
  selector: 'app-stay-editor',
  imports: [FormAlertsComponent, MatDatepickerModule, PanelComponent, ReactiveFormsModule],
  providers: HOUSE_DATES,
  templateUrl: './stay-editor.component.html',
  styleUrl: './stay-editor.component.css',
})
export class StayEditorComponent {
  private readonly stays = inject(ManagerStaysService);
  private readonly session = inject(SessionService);
  private readonly router = inject(Router);
  private readonly dialogs = inject(MatDialog);
  protected readonly house = inject(HouseStore);
  protected readonly t = inject(TextService).t;

  /** From the address; absent for a new stay. */
  readonly id = input<string>();
  /** From the address: the room of a new stay. */
  readonly room = input<string>();

  protected readonly form = inject(FormBuilder).nonNullable.group({
    roomId: new FormControl<number | null>(null),
    guest: '',
    arrival: new FormControl<Day | null>(null),
    arrivalTime: '',
    departure: new FormControl<Day | null>(null),
    departureTime: '',
    withoutDeparture: false,
    language: '',
    appearance: '',
  });
  protected readonly state = new FormState<StayForm, StayField>(this.form, {
    name: 'stay',
    fields: ORDER,
    explain: (error) => this.explain(error),
  });
  /** As the box has it, with the version that saving compares; undefined for a new one. */
  private readonly stored = signal<{ stay: StayDto; version: string | undefined } | undefined>(
    undefined,
  );
  protected readonly storedStay = computed(() => this.stored()?.stay);
  protected readonly isHere = computed(() => {
    const stay = this.storedStay();
    return !!stay && stay.status === 'BOOKED' && isHere(visitOf(stay), this.session.now());
  });

  protected readonly withoutDeparture = computed(() => this.state.values().withoutDeparture);
  protected readonly choices = computed(() => {
    const { property, rooms } = this.house.current()!;
    const room = rooms.find(({ id }) => id === this.state.values().roomId);
    const above = {
      language: room?.defaultLanguage ?? property.mainLanguage,
      appearance: room?.defaultAppearance ?? property.defaultAppearance,
    };
    return startChoices(property, above, 'stay.likeRoom', this.t);
  });

  constructor() {
    effect(() => {
      this.id();
      untracked(() => this.load());
    });
    this.form.controls.withoutDeparture.valueChanges.subscribe(() => {
      this.state.solved('departure');
      this.state.solved('departureTime');
    });
  }

  /** Also takes the current state after somebody else saved, in place of what was entered here. */
  protected async load(): Promise<void> {
    const id = this.id() ?? this.storedStay()?.id;
    await this.state.run(async () => {
      const [answer] = await Promise.all([
        id ? firstValueFrom(this.stays.getStay(Number(id), 'response')) : undefined,
        this.house.load(),
      ]);
      this.state.fill(answer ? this.store(answer) : this.newForm());
    });
  }

  /** Keeps it as the box has it now. */
  private store({ body, headers }: HttpResponse<StayDto>): StayForm {
    this.stored.set({ stay: body!, version: headers.get('ETag') ?? undefined });
    return this.storedForm(body!);
  }

  private storedForm(stay: StayDto): StayForm {
    const { property } = this.house.current()!;
    return {
      ...formOf(stay, this.house.time()!, property.defaultCheckOutTime!),
      ...offeredStart(property, stay),
    };
  }

  private newForm(): StayForm {
    const { property, rooms } = this.house.current()!;
    const wanted =
      rooms.length === 1 ? rooms[0] : rooms.find(({ id }) => id === Number(this.room()));
    return {
      roomId: wanted?.id ?? null,
      guest: '',
      arrival: this.house.time()!.day(this.session.now()),
      arrivalTime: property.defaultCheckInTime!,
      departure: null,
      departureTime: property.defaultCheckOutTime!,
      withoutDeparture: false,
      language: '',
      appearance: '',
    };
  }

  /** Writes a typed time out in full. */
  protected complete(field: 'arrivalTime' | 'departureTime'): void {
    const control = this.form.controls[field];
    const clock = clockTyped(control.value);
    if (clock && clock !== control.value) {
      control.setValue(clock);
    }
  }

  protected async save(): Promise<void> {
    const stored = this.stored();
    if (stored && !this.state.changed()) {
      return this.close();
    }
    const result = stayOf(this.form.getRawValue(), this.house.time()!, stored?.stay);
    if ('problems' in result) {
      this.state.show(
        Object.fromEntries(
          Object.entries(result.problems).map(([field, text]) => [field, this.t(text)]),
        ),
      );
      return;
    }
    await this.write(result.stay);
  }

  protected async endNow(): Promise<void> {
    const { stay } = this.stored()!;
    if (
      await confirmed(this.dialogs, {
        title: this.t('stay.endTitle', { guest: stay.displayName }),
        text: this.t(this.state.changed() ? 'stay.endTextUnsaved' : 'stay.endText'),
        yes: this.t('stay.end'),
        no: this.t('page.cancel'),
      })
    ) {
      await this.write({ ...stay, checkOut: this.session.now().toISOString() });
      if (this.state.enteredSince()) {
        // saving what was entered since must not take the end back
        const { departure, departureTime, withoutDeparture } = this.storedForm(this.storedStay()!);
        this.form.patchValue({ departure, departureTime, withoutDeparture });
      }
    }
  }

  protected async remove(): Promise<void> {
    const { stay } = this.stored()!;
    if (
      !(await confirmed(this.dialogs, {
        title: this.t('stay.deleteTitle', { guest: stay.displayName }),
        text: this.t(this.isHere() ? 'stay.deleteTextHere' : 'stay.deleteText'),
        yes: this.t('page.delete'),
        no: this.t('page.cancel'),
      }))
    ) {
      return;
    }
    await this.state.run(async () => {
      try {
        await firstValueFrom(this.stays.deleteStay(stay.id!));
      } catch (error) {
        // somebody else was faster
        if (!(error instanceof HttpErrorResponse) || error.status !== 404) {
          throw error;
        }
      }
      await this.done();
    });
  }

  protected close(): Promise<void> {
    // the closed editor is no page to go back to
    return this.router.navigate(['/stays'], { replaceUrl: true }).then(() => undefined);
  }

  private async write(stay: StayDto): Promise<void> {
    const stored = this.stored();
    const isDone = await this.state.save(async () =>
      this.store(
        await firstValueFrom(
          stored
            ? this.stays.updateStay(stored.stay.id!, stay, stored.version, 'response')
            : this.stays.createStay(stay, 'response'),
        ),
      ),
    );
    if (isDone) {
      await this.close();
    }
  }

  /** Nothing is unsaved any more. */
  private done(): Promise<void> {
    this.state.settle();
    return this.close();
  }

  private async explain(error: HttpErrorResponse): Promise<TextKey | Problems<StayField>> {
    if (error.status === 404) {
      return 'stay.gone';
    }
    const code = errorCode(error);
    const problems: Problems<StayField> = {};
    for (const detail of detailsOf(error)) {
      const field = FIELDS[detail.field ?? ''];
      if (field && !problems[field]) {
        problems[field] =
          code === 'stay-overlap'
            ? await this.overlapText(detail, field)
            : this.t(code === 'invalid-stay-range' ? 'stay.departureFirst' : 'field.refused');
      }
    }
    return problems;
  }

  /** Names the guest of the other stay and the end of it that is in the way. */
  private async overlapText(detail: ApiErrorDetail, field: StayField): Promise<string> {
    let other: StayDto;
    try {
      other = await firstValueFrom(this.stays.getStay(Number(detail.reference)));
    } catch {
      return this.t('stay.overlap');
    }
    const time = this.house.time()!;
    const { guest, from, until } = visitOf(other);
    const end = field === 'arrival' ? until : from;
    if (!end) {
      return this.t('stay.overlapEndless', { guest });
    }
    const now = this.session.now();
    // on the same day the time makes the difference
    const sameDay = time.day(end) === this.form.controls[field as 'arrival' | 'departure'].value;
    return this.t(field === 'arrival' ? 'stay.overlapUntil' : 'stay.overlapFrom', {
      guest,
      time: sameDay ? time.dateTime(end, now) : time.date(end, now),
    });
  }
}
