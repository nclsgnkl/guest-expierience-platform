import { Component, ElementRef, computed, inject, signal, viewChild } from '@angular/core';
import {
  ManagerAssetsService,
  ManagerAuditService,
  ManagerDevicesService,
  ManagerStaysService,
} from '@gxp/api-client';
import { firstValueFrom } from 'rxjs';

import { HouseStore } from '../core/house/house.store';
import { TextService } from '../core/i18n/text.service';
import { EDITORS } from '../core/modules/module-editor';
import { Reading } from '../core/page/reading';
import { formatDay } from '../core/time/days';
import { LogLine, Names, lineOf } from './log.model';

const PAGE_SIZE = 50;

/** Who changed what, by day and newest first. */
@Component({
  selector: 'app-log',
  templateUrl: './log.component.html',
  styleUrl: './log.component.css',
})
export class LogComponent {
  private readonly audit = inject(ManagerAuditService);
  private readonly stays = inject(ManagerStaysService);
  private readonly devices = inject(ManagerDevicesService);
  private readonly assets = inject(ManagerAssetsService);
  private readonly house = inject(HouseStore);
  private readonly editors = inject(EDITORS);
  private readonly texts = inject(TextService);
  protected readonly t = this.texts.t;
  private readonly title = viewChild.required<ElementRef<HTMLElement>>('title');

  /** The page that is read next; the one that is shown stands in the answer. */
  private readonly wanted = signal(0);
  protected readonly reading = new Reading(async () => {
    const page = await firstValueFrom(this.audit.listAuditEntries(this.wanted(), PAGE_SIZE));
    // afterwards: what somebody adds in between would otherwise count as deleted
    const [stays, devices, assets] = await Promise.all([
      firstValueFrom(this.stays.listStays()),
      firstValueFrom(this.devices.listDevices()),
      firstValueFrom(this.assets.listAssets()),
      this.house.load(),
    ]);
    return { page, stays, devices, assets };
  });

  protected readonly view = computed(() => {
    const house = this.house.current();
    const time = this.house.time();
    const read = this.reading.current()?.value;
    if (!house || !time || !read) {
      return undefined;
    }
    const names: Names = {
      room: namesOf(house.rooms, ({ displayName }) => displayName),
      stay: namesOf(read.stays, ({ displayName }) => displayName),
      device: namesOf(read.devices, ({ name }) => name),
      asset: namesOf(read.assets, ({ name }) => name || this.t('image.unnamed')),
    };
    const language = this.texts.language();
    const lines = read.page.entries.map((entry) =>
      lineOf(entry, names, this.editors, { t: this.t, language }),
    );
    const byDay = new Map<string, LogLine[]>();
    for (const line of lines) {
      const day = time.day(line.at);
      byDay.set(day, [...(byDay.get(day) ?? []), line]);
    }
    const { page, size, total } = read.page;
    const from = page * size + 1;
    const to = page * size + lines.length;
    const newer = page > 0 ? page - 1 : undefined;
    const older = to < total && lines.length > 0 ? page + 1 : undefined;
    return {
      time,
      days: [...byDay].map(([day, lines]) => ({
        day,
        name: formatDay(day, language, {
          weekday: 'long',
          day: 'numeric',
          month: 'long',
          year: 'numeric',
        }),
        lines,
      })),
      range: lines.length > 0 ? this.t('log.range', { from, to, total }) : this.t('log.none'),
      hasPages: newer !== undefined || older !== undefined,
      newer,
      older,
    };
  });

  protected async show(page: number): Promise<void> {
    if (this.reading.loading()) {
      return;
    }
    this.wanted.set(page);
    await this.reading.load();
    if (!this.reading.problem()) {
      // the new page begins at its top, also for the keyboard
      this.title().nativeElement.focus();
    }
  }
}

function namesOf<T extends { readonly id?: number }>(
  things: readonly T[],
  name: (thing: T) => string,
): ReadonlyMap<string, string> {
  return new Map(things.map((thing) => [String(thing.id), name(thing)]));
}
