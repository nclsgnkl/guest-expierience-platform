import {
  Component,
  DOCUMENT,
  DestroyRef,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { DeviceDto, ManagerDevicesService, ManagerStaysService, StayDto } from '@gxp/api-client';
import { NgIcon } from '@ng-icons/core';
import { firstValueFrom } from 'rxjs';

import { HouseStore } from '../core/house/house.store';
import { TextKey, TextService } from '../core/i18n/text.service';
import { problemOf } from '../core/session/attempt';
import { SessionService } from '../core/session/session.service';
import { HouseTime } from '../core/time/house-time';
import { RoomState, SilentScreen, TodayEntry, overviewOf } from './overview.model';

/** Coming back to the page after this long reads everything again. */
const OLD_AFTER_MS = 60_000;

const SCREEN_TEXTS: Record<RoomState['screen'], TextKey> = {
  on: 'overview.screenOn',
  silent: 'overview.screenSilent',
  none: 'overview.screenNone',
};

/**
 * Who is here, who comes and goes, which screens do not report. It is read when the page opens,
 * after a login and when somebody returns to it, never in the background: every request would
 * keep the session alive.
 */
@Component({
  selector: 'app-overview',
  imports: [NgIcon],
  templateUrl: './overview.component.html',
  styleUrl: './overview.component.css',
})
export class OverviewComponent {
  private readonly session = inject(SessionService);
  private readonly house = inject(HouseStore);
  private readonly stays = inject(ManagerStaysService);
  private readonly devices = inject(ManagerDevicesService);
  private readonly texts = inject(TextService);
  protected readonly t = this.texts.t;

  private readonly data = signal<{ stays: StayDto[]; devices: DeviceDto[]; at: Date } | undefined>(
    undefined,
  );
  protected readonly loading = signal(false);
  protected readonly problem = signal<TextKey | undefined>(undefined);

  private readonly time = computed(() => {
    const house = this.house.current();
    return house && new HouseTime(house.property.timezone, this.texts.language());
  });
  protected readonly overview = computed(() => {
    const house = this.house.current();
    const data = this.data();
    const time = this.time();
    return (
      house && data && time && overviewOf(house.rooms, data.stays, data.devices, data.at, time)
    );
  });

  constructor() {
    effect(() => {
      this.session.logins();
      untracked(() => this.load());
    });

    const document = inject(DOCUMENT);
    const returned = () => {
      const age = this.session.now().getTime() - (this.data()?.at.getTime() ?? 0);
      if (!document.hidden && this.session.minutesLeft() === undefined && age > OLD_AFTER_MS) {
        void this.load();
      }
    };
    document.addEventListener('visibilitychange', returned);
    inject(DestroyRef).onDestroy(() => document.removeEventListener('visibilitychange', returned));
  }

  protected async load(): Promise<void> {
    if (this.loading()) {
      return;
    }
    this.loading.set(true);
    try {
      const [stays, devices] = await Promise.all([
        firstValueFrom(this.stays.listStays()),
        firstValueFrom(this.devices.listDevices()),
        this.house.load(),
      ]);
      this.data.set({ stays, devices, at: this.session.now() });
      this.problem.set(undefined);
    } catch (error) {
      this.problem.set(problemOf(error));
    } finally {
      this.loading.set(false);
    }
  }

  protected title(now: Date): string {
    return this.time()!.longDate(now);
  }

  protected clock(at: Date): string {
    return this.time()!.time(at);
  }

  protected silentText(screen: SilentScreen, now: Date): { before: string; after: string } {
    const since = this.isToday(screen.since, now)
      ? this.clock(screen.since)
      : `${this.time()!.date(screen.since, now)}, ${this.clock(screen.since)}`;
    // the name of the room is set apart, so it stays out of the text
    const [before, after] = this.t(screen.device ? 'overview.silentNamed' : 'overview.silent', {
      device: screen.device ?? '',
      time: since,
      room: '\n',
    }).split('\n');
    return { before: before!, after: after! };
  }

  protected kindText(entry: TodayEntry): string {
    return this.t(entry.kind === 'arrival' ? 'overview.arrival' : 'overview.departure');
  }

  protected screenText(room: RoomState): string {
    return this.t(SCREEN_TEXTS[room.screen]);
  }

  /** Until when the room stays as it is. */
  protected untilText(room: RoomState, now: Date): string {
    if (!room.current) {
      return room.next
        ? this.t('overview.until', { time: this.day(room.next.from, now) })
        : this.t('overview.nothingPlanned');
    }
    const until = room.current.until;
    if (!until) {
      return this.t('overview.noDeparture');
    }
    return this.isToday(until, now)
      ? this.t('overview.leavesToday', { time: this.day(until, now) })
      : this.t('overview.until', {
          time: `${this.day(until, now)}, ${this.clock(until)}`,
        });
  }

  /** Undefined where nothing can follow or the vacant room already says so. */
  protected nextText(room: RoomState, now: Date): string | undefined {
    if (room.next) {
      return this.t('overview.next', {
        guest: room.next.guest,
        time: this.day(room.next.from, now),
      });
    }
    return room.current?.until ? this.t('overview.nextVacant') : undefined;
  }

  private day(at: Date, now: Date): string {
    return this.isToday(at, now)
      ? this.t('overview.todayAt', { time: this.clock(at) })
      : this.time()!.date(at, now);
  }

  private isToday(at: Date, now: Date): boolean {
    return this.time()!.day(at) === this.time()!.day(now);
  }
}
