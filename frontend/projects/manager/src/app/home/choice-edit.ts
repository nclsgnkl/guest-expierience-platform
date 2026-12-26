import type { HttpErrorResponse } from '@angular/common/http';
import { Signal, computed, signal } from '@angular/core';
import { FormControl, FormGroup } from '@angular/forms';

import { roomsIn } from '../core/guest-app/sections';
import type { TextKey } from '../core/i18n/text.service';
import { FormState, detailsOf } from '../core/page/form-state';
import type { Stored } from '../core/page/stored';
import { errorCode } from '../core/session/attempt';
import type { WidgetValues } from './widget-values';

/** A card or widget on the home screen. */
export interface Chosen {
  /** Its module and its own key. */
  readonly key: string;
  /** Of a widget. */
  readonly settings?: WidgetValues;
}

/** What a room shows: what the property has, a choice of its own, or nothing. */
export type Source = 'house' | 'own' | 'none';

interface ChoiceForm {
  items: Chosen[];
  /** Always `own` for the property itself. */
  source: Source;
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
    source: new FormControl<Source>('own', { nonNullable: true }),
  });
  readonly state: FormState<ChoiceForm, 'items'>;
  /** Those of the property where the room follows it. */
  readonly chosen: Signal<readonly Chosen[]>;
  readonly source: Signal<Source>;
  /** The room's own choice as it was last, for when somebody comes back to it. */
  private own: readonly Chosen[] | undefined;
  /** As it was last, so that what is switched off and on again keeps its settings. */
  private readonly known = new Map<string, Chosen>();
  /** By module, the rooms whose menu lacks its section. */
  readonly offInRooms = signal<ReadonlyMap<string, readonly number[]>>(new Map());

  constructor(
    readonly name: string,
    /** Null where a room shows what the property has. */
    private readonly stored: Stored<T[] | null>,
    private readonly map: { from: (stored: T) => Chosen; to: (chosen: Chosen) => T },
    /** Something that this page shows was changed elsewhere. */
    private readonly refresh: () => void,
    /** For a room: what the property has. */
    private readonly house?: Stored<T[] | null>,
  ) {
    this.state = new FormState(this.form, {
      name,
      fields: ['items'],
      explain: (error) => this.explain(error),
    });
    this.chosen = computed(() => this.state.values().items);
    this.source = computed(() => this.state.values().source);
    void this.load();
  }

  load(): Promise<void> {
    return this.state.run(async () => {
      await Promise.all([this.stored.load(), this.house?.load()]);
      this.undo();
    });
  }

  undo(): void {
    const { items, source } = this.storedForm();
    this.own = source === 'own' ? items : undefined;
    this.state.fill({ items, source });
    this.remember();
    this.forget();
  }

  private storedForm(): ChoiceForm {
    const { value } = this.stored.current()!;
    const source = !value ? 'house' : this.house && value.length === 0 ? 'none' : 'own';
    return { items: source === 'own' ? value!.map(this.map.from) : [...this.ofHouse()], source };
  }

  /** Whether nothing is left unsaved. */
  async save(): Promise<boolean> {
    if (this.state.changed()) {
      this.forget();
      const isDone = await this.state.save(async () => {
        const { items, source } = this.form.getRawValue();
        await this.stored.save(
          source === 'house' ? null : source === 'none' ? [] : items.map(this.map.to),
        );
        return this.storedForm();
      });
      if (isDone) {
        this.undo();
      }
    }
    return !this.state.changed();
  }

  choose(items: readonly Chosen[]): void {
    this.forget();
    this.form.setValue({ items: [...items], source: 'own' });
    this.own = items;
    this.remember();
  }

  /**
   * For a room.
   *
   * @param isPossible whether the room can have it; its own choice begins with those of the property
   */
  take(source: Source, isPossible: (chosen: Chosen) => boolean): void {
    if (source === 'own') {
      this.choose(this.own ?? this.ofHouse().filter(isPossible));
      return;
    }
    this.forget();
    this.form.setValue({ items: [...this.ofHouse()], source });
    this.remember();
  }

  /** To switch it on. */
  last(key: string): Chosen {
    return this.known.get(key) ?? { key };
  }

  private ofHouse(): readonly Chosen[] {
    return (this.house?.current()?.value ?? []).map(this.map.from);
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
