import { HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { GuestService, type GuestWidgetSettings } from '@gxp/api-client';
import { firstValueFrom, timeout, type Observable } from 'rxjs';

import type { Localized } from '../content/property.model';
import type { SettingField, SettingValues, WidgetSettings } from '../content/widget-settings';
import { texts } from './guest-content.mapper';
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

const KINDS: readonly SettingField['kind'][] = ['toggle', 'single', 'multiple'];

/** Throws unless all of it is as agreed: nothing catches what fails while it is drawn. */
function toSettings({ fields, values }: GuestWidgetSettings): WidgetSettings {
  return {
    fields: list(fields).map(({ name, kind, label, hint, dependsOn, choices }) => ({
      name: string(name),
      kind: KINDS.find((known) => known === kind) ?? malformed(),
      label: text(label),
      hint: hint == null ? null : text(hint),
      dependsOn: dependsOn == null ? null : string(dependsOn),
      choices:
        choices == null
          ? null
          : list(choices).map((choice) => ({
              value: string(choice.value),
              label: text(choice.label),
              availableFor: list(choice.availableFor ?? []).map(string),
            })),
    })),
    values: Object.fromEntries(
      Object.entries(values).map(([name, chosen]) => [name, list(chosen).map(string)]),
    ),
  };
}

function malformed(): never {
  throw new Error('widget settings are malformed');
}

function list<T>(value: readonly T[]): readonly T[] {
  return Array.isArray(value) ? value : malformed();
}

function string(value: unknown): string {
  return typeof value === 'string' ? value : malformed();
}

function text(value: unknown): Localized<string> {
  const readable = texts(value);
  return Object.keys(readable).length > 0 ? readable : malformed();
}
