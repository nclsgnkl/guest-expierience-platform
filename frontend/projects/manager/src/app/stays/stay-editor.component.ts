import { A11yModule } from '@angular/cdk/a11y';
import { HttpErrorResponse } from '@angular/common/http';
import {
  Component,
  DOCUMENT,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatDialog } from '@angular/material/dialog';
import { Router } from '@angular/router';
import {
  ApiErrorDetail,
  AppearanceMode,
  LanguageCode,
  ManagerStaysService,
  StayDto,
} from '@gxp/api-client';
import { NgIcon } from '@ng-icons/core';
import { firstValueFrom, map } from 'rxjs';

import { HouseStore } from '../core/house/house.store';
import { TextKey, TextService } from '../core/i18n/text.service';
import { confirmed } from '../core/page/confirm.component';
import { UnsavedChanges } from '../core/page/unsaved-changes';
import { errorCode, problemOf } from '../core/session/attempt';
import { SessionService } from '../core/session/session.service';
import { isHere, visitOf } from '../core/stays/visit';
import type { Day } from '../core/time/days';
import { HOUSE_DATES } from '../core/time/house-date-adapter';
import { clockTyped } from '../core/time/typed';
import { StayField, StayForm, formOf, stayOf } from './stay-form';

const APPEARANCE_TEXTS: Record<AppearanceMode, TextKey> = {
  light: 'appearance.light',
  dark: 'appearance.dark',
  system: 'appearance.system',
};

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

/** One stay, new or stored: a panel over the list on the PC, the whole page on the phone. */
@Component({
  selector: 'app-stay-editor',
  imports: [A11yModule, MatDatepickerModule, NgIcon, ReactiveFormsModule],
  providers: HOUSE_DATES,
  templateUrl: './stay-editor.component.html',
  styleUrl: './stay-editor.component.css',
})
export class StayEditorComponent {
  private readonly stays = inject(ManagerStaysService);
  private readonly session = inject(SessionService);
  private readonly router = inject(Router);
  private readonly dialogs = inject(MatDialog);
  private readonly document = inject(DOCUMENT);
  private readonly injector = inject(Injector);
  private readonly texts = inject(TextService);
  protected readonly house = inject(HouseStore);
  protected readonly t = this.texts.t;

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
  private readonly values = toSignal(
    this.form.valueChanges.pipe(map(() => this.form.getRawValue())),
    { initialValue: this.form.getRawValue() },
  );
  /** What the fields held at first; undefined until there is something to edit. */
  private readonly initial = signal<StayForm | undefined>(undefined);
  protected readonly ready = computed(() => this.initial() !== undefined);
  private readonly changed = computed(() => {
    const initial = this.initial();
    return !!initial && JSON.stringify(initial) !== JSON.stringify(this.values());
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

  protected readonly busy = signal(false);
  protected readonly problem = signal<TextKey | undefined>(undefined);
  protected readonly problems = signal<Partial<Record<StayField, string>>>({});
  /** Somebody else saved the same stay meanwhile. */
  protected readonly outdated = signal(false);

  protected readonly withoutDeparture = computed(() => this.values().withoutDeparture);
  /** What the screen of the chosen room starts with by itself. */
  private readonly roomDefaults = computed(() => {
    const { property, rooms } = this.house.current()!;
    const room = rooms.find(({ id }) => id === this.values().roomId);
    return {
      language: this.languageText(room?.defaultLanguage ?? property.mainLanguage),
      appearance: this.t(APPEARANCE_TEXTS[room?.defaultAppearance ?? property.defaultAppearance]),
    };
  });
  protected readonly choices = computed(() => {
    const { property } = this.house.current()!;
    const likeRoom = (value: string) => ({ value: '', text: this.t('stay.likeRoom', { value }) });
    const start = this.roomDefaults();
    return [
      {
        name: 'language' as const,
        label: 'stay.language' as const,
        options: [
          likeRoom(start.language),
          ...property.languages.map(({ code }) => ({ value: code, text: this.languageText(code) })),
        ],
      },
      {
        name: 'appearance' as const,
        label: 'stay.appearance' as const,
        options: [
          likeRoom(start.appearance),
          ...property.appearances.map(({ mode }) => ({
            value: mode,
            text: this.t(APPEARANCE_TEXTS[mode]),
          })),
        ],
      },
    ];
  });

  constructor() {
    inject(UnsavedChanges).watch(() => this.changed());
    effect(() => {
      this.id();
      untracked(() => this.load());
    });
    // what somebody corrects is no problem any more
    for (const field of ORDER) {
      this.form.get(field)!.valueChanges.subscribe(() => this.solved(field));
    }
    this.form.controls.withoutDeparture.valueChanges.subscribe(() => {
      this.solved('departure');
      this.solved('departureTime');
    });
  }

  /** Also takes the current state after somebody else saved, in place of what was entered here. */
  protected async load(): Promise<void> {
    const id = this.id();
    await this.run(async () => {
      const [answer] = await Promise.all([
        id ? firstValueFrom(this.stays.getStay(Number(id), 'response')) : undefined,
        this.house.load(),
      ]);
      const stay = answer?.body ?? undefined;
      this.stored.set(stay && { stay, version: answer!.headers.get('ETag') ?? undefined });
      this.fill(stay ? this.storedForm(stay) : this.newForm());
    });
  }

  private storedForm(stay: StayDto): StayForm {
    const { property } = this.house.current()!;
    const form = formOf(stay, this.house.time()!, property.defaultCheckOutTime!);
    // the box passes over what is not offered any more, and would refuse to save it
    if (!property.languages.some(({ code }) => code === form.language)) {
      form.language = '';
    }
    if (!property.appearances.some(({ mode }) => mode === form.appearance)) {
      form.appearance = '';
    }
    return form;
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

  private fill(form: StayForm): void {
    this.form.setValue(form);
    this.initial.set(this.form.getRawValue());
    this.problems.set({});
    this.outdated.set(false);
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
    if (stored && !this.changed()) {
      return this.close();
    }
    const result = stayOf(this.form.getRawValue(), this.house.time()!, stored?.stay);
    if ('problems' in result) {
      this.show(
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
        text: this.t(this.changed() ? 'stay.endTextUnsaved' : 'stay.endText'),
        yes: this.t('stay.end'),
        no: this.t('stay.cancel'),
      })
    ) {
      await this.write({ ...stay, checkOut: this.session.now().toISOString() });
    }
  }

  protected async remove(): Promise<void> {
    const { stay } = this.stored()!;
    if (
      !(await confirmed(this.dialogs, {
        title: this.t('stay.deleteTitle', { guest: stay.displayName }),
        text: this.t(this.isHere() ? 'stay.deleteTextHere' : 'stay.deleteText'),
        yes: this.t('stay.delete'),
        no: this.t('stay.cancel'),
      }))
    ) {
      return;
    }
    await this.run(async () => {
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
    await this.run(async () => {
      await firstValueFrom(
        stored
          ? this.stays.updateStay(stored.stay.id!, stay, stored.version)
          : this.stays.createStay(stay),
      );
      await this.done();
    });
  }

  /** Nothing is unsaved any more. */
  private done(): Promise<void> {
    this.initial.set(this.form.getRawValue());
    return this.close();
  }

  private async run(action: () => Promise<void>): Promise<void> {
    if (this.busy()) {
      return;
    }
    this.busy.set(true);
    this.problem.set(undefined);
    try {
      await action();
    } catch (error) {
      await this.explain(error);
    } finally {
      this.busy.set(false);
    }
  }

  private async explain(error: unknown): Promise<void> {
    if (!(error instanceof HttpErrorResponse)) {
      this.problem.set(problemOf(error));
      return;
    }
    if (error.status === 412) {
      this.outdated.set(true);
      return;
    }
    if (error.status === 404) {
      this.problem.set('stay.gone');
      return;
    }
    const code = errorCode(error);
    const problems: Partial<Record<StayField, string>> = {};
    for (const detail of detailsOf(error)) {
      const field = FIELDS[detail.field ?? ''];
      if (field && !problems[field]) {
        problems[field] =
          code === 'stay-overlap'
            ? await this.overlapText(detail, field)
            : this.t(code === 'invalid-stay-range' ? 'stay.departureFirst' : 'stay.refused');
      }
    }
    if (Object.keys(problems).length > 0) {
      this.show(problems);
    } else {
      this.problem.set(problemOf(error));
    }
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

  private show(problems: Partial<Record<StayField, string>>): void {
    this.problems.set(problems);
    const first = ORDER.find((field) => problems[field]);
    afterNextRender(() => this.document.getElementById(`stay-${first}`)?.focus(), {
      injector: this.injector,
    });
  }

  private solved(field: StayField): void {
    if (this.problems()[field]) {
      this.problems.update((problems) => ({ ...problems, [field]: undefined }));
    }
  }

  private languageText(code: LanguageCode): string {
    return this.t(code === 'de' ? 'language.de' : 'language.en');
  }
}

function detailsOf(error: HttpErrorResponse): ApiErrorDetail[] {
  return (error.error as { details?: ApiErrorDetail[] } | null)?.details ?? [];
}
