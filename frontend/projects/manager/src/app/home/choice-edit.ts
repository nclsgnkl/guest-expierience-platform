import type { HttpErrorResponse } from '@angular/common/http';
import { Signal, computed, signal } from '@angular/core';
import { FormControl, FormGroup } from '@angular/forms';

import { roomsIn } from '../core/guest-app/sections';
import type { TextKey } from '../core/i18n/text.service';
import { FormState, detailsOf } from '../core/page/form-state';
import type { StoredList } from '../core/page/stored-list';
import { errorCode } from '../core/session/attempt';
import type { WidgetValues } from './widget-values';

/** A card or widget on the home screen. */
export interface Chosen {
  /** Its module and its own key. */
  readonly key: string;
  /** Of a widget. */
  readonly settings?: WidgetValues;
}

export const keyOf = (module: string, name: string) => `${module}/${name}`;
export const moduleOf = (key: string) => key.split('/')[0]!;
export const nameIn = (key: string) => key.slice(moduleOf(key).length + 1);

/**
 * For the constructor of the page: the cards or the widgets that somebody chooses. Each are saved
 * by themselves, so that what the box refuses of the one doesn't keep the other unsaved.
 */
export class ChoiceEdit<T> {
  private readonly form = new FormGroup({
    items: new FormControl<Chosen[]>([], { nonNullable: true }),
  });
  readonly state: FormState<{ items: Chosen[] }, 'items'>;
  readonly chosen: Signal<readonly Chosen[]>;
  /** As it was last, so that what is switched off and on again keeps its settings. */
  private readonly known = new Map<string, Chosen>();
  /** By module, the rooms whose menu lacks its section. */
  readonly offInRooms = signal<ReadonlyMap<string, readonly number[]>>(new Map());

  constructor(
    readonly name: string,
    private readonly stored: StoredList<T>,
    private readonly map: { from: (stored: T) => Chosen; to: (chosen: Chosen) => T },
    /** Something that this page shows was changed elsewhere. */
    private readonly refresh: () => void,
  ) {
    this.state = new FormState(this.form, {
      name,
      fields: ['items'],
      explain: (error) => this.explain(error),
    });
    this.chosen = computed(() => this.state.values().items);
    void this.load();
  }

  load(): Promise<void> {
    return this.state.run(async () => {
      await this.stored.load();
      this.undo();
    });
  }

  undo(): void {
    this.state.fill({ items: this.stored.current()!.list.map(this.map.from) });
    this.remember();
    this.forget();
  }

  /** Whether nothing is left unsaved. */
  async save(): Promise<boolean> {
    if (this.state.changed()) {
      this.forget();
      await this.state.run(async () => {
        await this.stored.save(this.form.getRawValue().items.map(this.map.to));
        this.undo();
      });
    }
    return !this.state.changed();
  }

  choose(items: readonly Chosen[]): void {
    this.forget();
    this.form.setValue({ items: [...items] });
    this.remember();
  }

  /** To switch it on. */
  last(key: string): Chosen {
    return this.known.get(key) ?? { key };
  }

  private remember(): void {
    this.chosen().forEach((chosen) => this.known.set(chosen.key, chosen));
  }

  private forget(): void {
    this.offInRooms.set(new Map());
    this.state.problem.set(undefined);
  }

  private explain(error: HttpErrorResponse): TextKey | undefined {
    const code = errorCode(error);
    if (code === 'target-disabled') {
      this.refresh();
      const details = detailsOf(error);
      const modules = new Set(details.map(({ reference }) => moduleOf(reference!)));
      this.offInRooms.set(
        new Map(
          [...modules].map((module) => [
            module,
            roomsIn(details.filter(({ reference }) => moduleOf(reference!) === module)),
          ]),
        ),
      );
      return 'home.refused';
    }
    if (code === 'value-not-offered' || code === 'validation-failed') {
      this.refresh();
      return 'home.valueGone';
    }
    return undefined;
  }
}
