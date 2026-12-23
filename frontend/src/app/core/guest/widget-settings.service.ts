import { HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { GuestService, type GuestWidgetSettings } from '@gxp/api-client';
import { firstValueFrom, timeout, type Observable } from 'rxjs';

import type { SettingValues, WidgetSettings } from '../content/widget-settings';
import { FETCH_TIMEOUT_MS, GuestDataService, stayOf } from './guest-data.service';

/** Loads and saves what the guest can set in a widget. Nothing here logs. */
@Injectable({ providedIn: 'root' })
export class WidgetSettingsService {
  private readonly api = inject(GuestService);
  private readonly guestData = inject(GuestDataService);

  /** `null` when they cannot be had right now. */
  async load(module: string, widget: string): Promise<WidgetSettings | null> {
    const answer = await this.ask(this.api.getGuestWidgetSettings(module, widget));
    try {
      return answer && toSettings(answer.body);
    } catch {
      return null; // not in the agreed form
    }
  }

  /**
   * `values` holds every field, chosen in the stay on screen: settings close with it.
   * Whether they were saved.
   */
  async save(module: string, widget: string, values: SettingValues): Promise<boolean> {
    const stayKey = stayOf(this.guestData.payload());
    if (stayKey === null) {
      return false;
    }
    const copy = Object.fromEntries(
      Object.entries(values).map(([name, list]) => [name, [...list]]),
    );
    const update = { stayKey, values: copy };
    return (await this.ask(this.api.putGuestWidgetSettings(module, widget, update))) !== null;
  }

  /** Resolves once the content has caught up with what was saved, or cannot. */
  caughtUp(): Promise<void> {
    return this.guestData.refreshAnew();
  }

  private async ask<T>(request: Observable<T>): Promise<{ body: T } | null> {
    try {
      return { body: await firstValueFrom(request.pipe(timeout(FETCH_TIMEOUT_MS))) };
    } catch (error) {
      if (error instanceof HttpErrorResponse && error.status === 401) {
        this.guestData.handleUnauthorized();
      } else if (error instanceof HttpErrorResponse && error.status === 409) {
        void this.guestData.refreshAnew(); // another guest, or none: content under way may be older
      } else {
        // the box is gone, or the widget is
        void this.guestData.refresh();
      }
      return null;
    }
  }
}

function toSettings({ fields, values }: GuestWidgetSettings): WidgetSettings {
  return {
    fields: fields.map(({ name, kind, label, hint, dependsOn, choices }) => ({
      name,
      kind,
      label,
      hint: hint ?? null,
      dependsOn: dependsOn ?? null,
      choices:
        choices?.map((choice) => ({
          value: choice.value,
          label: choice.label,
          availableFor: choice.availableFor ?? [],
        })) ?? null,
    })),
    values,
  };
}
