import {
  Component,
  ElementRef,
  OnDestroy,
  afterNextRender,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { ManagerStaysService, StayStatus } from '@gxp/api-client';
import { NgIcon } from '@ng-icons/core';
import { firstValueFrom } from 'rxjs';

import { HouseStore } from '../core/house/house.store';
import { TextKey, TextService } from '../core/i18n/text.service';
import { Reading } from '../core/page/reading';
import { Attempt, errorCode } from '../core/session/attempt';
import { SessionService } from '../core/session/session.service';
import { isHere, visitOf } from '../core/stays/visit';
import { FactoryReset } from './factory-reset';

/** By the code of the error, or by its status where any code means the same. */
const PROBLEMS: Readonly<Record<string, TextKey>> = {
  'current-password-mismatch': 'reset.wrong',
  'factory-reset-on-site-only': 'reset.onSiteOnly',
  'factory-reset-in-progress': 'reset.inProgress',
  401: 'reset.loginEnded',
  500: 'reset.notBegun',
};
const AT_FIELD: readonly (TextKey | undefined)[] = ['reset.wrong', 'problem.tooMany'];

/** Says what a reset to factory settings deletes, and asks for the password to do it. */
@Component({
  selector: 'app-factory-reset',
  imports: [NgIcon, RouterLink],
  templateUrl: './factory-reset.component.html',
  styleUrl: './factory-reset.component.css',
})
export class FactoryResetComponent implements OnDestroy {
  private readonly reset = inject(FactoryReset);
  private readonly house = inject(HouseStore);
  private readonly stays = inject(ManagerStaysService);
  private readonly understood = viewChild.required<ElementRef<HTMLInputElement>>('understood');
  private readonly password = viewChild.required<ElementRef<HTMLInputElement>>('password');
  protected readonly session = inject(SessionService);
  protected readonly t = inject(TextService).t;

  protected readonly deleted: readonly TextKey[] = [
    'reset.deletedHouse',
    'reset.deletedLook',
    'reset.deletedSections',
    'reset.deletedScreens',
    'reset.deletedLog',
  ];
  protected readonly ready = signal(false);

  protected readonly reading = new Reading(async () => {
    const [stays] = await Promise.all([firstValueFrom(this.stays.listStays()), this.house.load()]);
    return stays;
  });
  /** Who loses the screen; undefined when nobody is here. */
  protected readonly warning = computed(() => {
    const read = this.reading.current();
    const rooms = this.house.current()?.rooms ?? [];
    const guests = (read?.value ?? [])
      .filter((stay) => stay.status === StayStatus.Booked && isHere(visitOf(stay), read!.at))
      .map(({ displayName, roomId }) => {
        const room = rooms.find(({ id }) => id === roomId)?.displayName;
        return room ? `${displayName} (${room})` : displayName;
      });
    return guests.length > 0
      ? this.t(guests.length === 1 ? 'reset.guest' : 'reset.guests', { guests: guests.join(', ') })
      : undefined;
  });

  protected readonly attempt = new Attempt(
    (error) => PROBLEMS[errorCode(error) ?? ''] ?? PROBLEMS[error.status],
  );
  protected readonly atField = computed(() => this.problem(true));
  protected readonly besides = computed(() => this.problem(false));

  constructor() {
    if (this.reset.notBegun()) {
      // back from waiting: what went wrong is said below the lists, out of sight on a phone
      afterNextRender(() => this.password().nativeElement.focus());
    }
  }

  ngOnDestroy(): void {
    this.password().nativeElement.value = '';
    this.reset.notBegun.set(false);
  }

  /** Reads the fields themselves, because browsers fill in passwords without telling. */
  protected isReady(): boolean {
    return this.understood().nativeElement.checked && this.password().nativeElement.value !== '';
  }

  protected async submit(event: Event): Promise<void> {
    event.preventDefault();
    if (!this.isReady()) {
      return;
    }
    const field = this.password().nativeElement;
    const password = field.value;
    const done = await this.attempt.run(() => this.reset.request(password));
    field.value = '';
    this.ready.set(false);
    if (!done && this.attempt.problem() === 'reset.wrong') {
      field.focus();
    }
  }

  private problem(atField: boolean): string {
    const problem =
      this.attempt.problem() ?? (this.reset.notBegun() ? 'reset.notBegun' : undefined);
    return problem && AT_FIELD.includes(problem) === atField ? this.t(problem) : '';
  }
}
