import { Component, computed, inject } from '@angular/core';
import { ManagerDevicesService, ManagerMenuService, ManagerStaysService } from '@gxp/api-client';
import { RouterLink } from '@angular/router';
import { NgIcon } from '@ng-icons/core';
import { firstValueFrom } from 'rxjs';

import { sectionsOf } from '../core/guest-app/sections';
import { missingTexts } from '../core/guest-texts/greeting-texts';
import { HouseStore } from '../core/house/house.store';
import { LANGUAGE_TEXTS } from '../core/house/start-choices';
import { TextKey, TextService } from '../core/i18n/text.service';
import { EDITORS, editorPath } from '../core/modules/module-editor';
import { Reading } from '../core/page/reading';
import { ResetFailedComponent } from '../factory-reset/reset-failed.component';
import { Onboarding } from '../onboarding/onboarding';
import { SetupProgressComponent } from '../onboarding/setup-progress.component';
import { PreviewButtonComponent } from '../preview/preview-button.component';
import { RoomState, SilentScreen, TodayEntry, overviewOf } from './overview.model';

const SCREEN_TEXTS: Record<RoomState['screen'], TextKey> = {
  on: 'overview.screenOn',
  silent: 'overview.screenSilent',
  none: 'overview.screenNone',
};

/** Who is here, who comes and goes, which screens do not report. */
@Component({
  selector: 'app-overview',
  imports: [
    NgIcon,
    PreviewButtonComponent,
    ResetFailedComponent,
    RouterLink,
    SetupProgressComponent,
  ],
  templateUrl: './overview.component.html',
  styleUrl: './overview.component.css',
})
export class OverviewComponent {
  private readonly house = inject(HouseStore);
  private readonly stays = inject(ManagerStaysService);
  private readonly devices = inject(ManagerDevicesService);
  private readonly menu = inject(ManagerMenuService);
  private readonly editors = inject(EDITORS);
  private readonly texts = inject(TextService);
  protected readonly onboarding = inject(Onboarding);
  protected readonly t = this.texts.t;
  private readonly time = this.house.time;

  protected readonly reading = new Reading(async () => {
    const [stays, devices, sections, menu] = await Promise.all([
      firstValueFrom(this.stays.listStays()),
      firstValueFrom(this.devices.listDevices()),
      firstValueFrom(this.menu.getMenuCatalogue()),
      firstValueFrom(this.menu.getMenuConfig()),
      this.house.load(),
      this.onboarding.reload(),
    ]);
    return { stays, devices, sections, menu };
  });
  protected readonly overview = computed(() => {
    const house = this.house.current();
    const read = this.reading.current();
    const time = this.time();
    return (
      house &&
      read &&
      time &&
      overviewOf(house.rooms, read.value.stays, read.value.devices, read.at, time)
    );
  });

  /**
   * What a guest would miss on the screen, once there is a room for one. A room with a picture of
   * its own does not need that of the property.
   */
  protected readonly setup = computed(() => {
    const { property, rooms } = this.house.current()!;
    const languages = property.languages
      .map(({ code }) => code)
      .filter((code) => missingTexts(property, code).length > 0);
    // the box writes null for what is not set, whatever the client's types say
    const names = [
      ...(property.logoAssetId == null ? [this.t('image.logo')] : []),
      ...(property.artworkAssetId == null &&
      rooms.some(({ artworkAssetId }) => artworkAssetId == null)
        ? [this.t('image.artwork')]
        : []),
      ...languages.map((code) =>
        this.t('overview.textsIn', { language: this.t(LANGUAGE_TEXTS[code]) }),
      ),
    ];
    return rooms.length > 0 && names.length > 0
      ? { names: names.join(', '), address: { language: languages[0] } }
      : undefined;
  });

  /** What guests have in their menu and find empty, as far as it is set up in this app. */
  protected readonly emptySections = computed(() => {
    const { rooms } = this.house.current()!;
    const { sections, menu } = this.reading.current()!.value;
    const states = sectionsOf(sections, menu, this.texts.language());
    return this.editors
      .filter(({ key }) => {
        const section = states.get(key);
        return rooms.length > 0 && section?.on && section.content === 'missing';
      })
      .map(({ key, name }) => ({ path: editorPath(key), name: name[this.texts.language()] }));
  });

  protected title(now: Date): string {
    return this.time()!.longDate(now);
  }

  protected clock(at: Date): string {
    return this.time()!.time(at);
  }

  protected silentText(screen: SilentScreen, now: Date): { before: string; after: string } {
    const since = this.isToday(screen.since, now)
      ? this.clock(screen.since)
      : this.time()!.dateTime(screen.since, now);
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

  /** What is left to set up; undefined when every room has a screen. */
  protected withoutScreen(
    rooms: readonly RoomState[],
  ): { text: string; address: { room?: number } } | undefined {
    const missing = rooms.filter(({ screen }) => screen === 'none');
    if (missing.length === 0) {
      return undefined;
    }
    const names = missing.map(({ name }) => name).join(', ');
    return missing.length === 1
      ? {
          text: this.t('overview.withoutScreen', { room: names }),
          address: { room: missing[0]!.id },
        }
      : { text: this.t('overview.withoutScreens', { rooms: names }), address: {} };
  }

  /** The stay that somebody looks for here: that of who is there, else of who comes next. */
  protected stayOf(room: RoomState): number | undefined {
    return (room.current ?? room.next)?.id;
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
      : this.t('overview.until', { time: this.time()!.dateTime(until, now) });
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
