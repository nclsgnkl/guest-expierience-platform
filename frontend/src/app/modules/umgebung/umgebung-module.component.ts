import {
  Component,
  DestroyRef,
  computed,
  inject,
  input,
  linkedSignal,
  signal,
} from '@angular/core';
import { NgIcon } from '@ng-icons/core';

import { LoadingSpinnerComponent } from '../../core/modules/loading-spinner.component';
import { LIVE_WAITING, type LiveNarrow, type LiveState } from '../../core/modules/module-api';
import { momentIn } from './opening-hours';
import { CATEGORIES, filtersOf, guestPlaces, matches, type Filter } from './places';
import type { Surroundings, UmgebungScreen } from './umgebung.definition';
import { UmgebungListComponent } from './umgebung-list.component';
import { UmgebungPlaceComponent } from './umgebung-place.component';
import { fill } from './umgebung.texts';

const TICK_MS = 10_000;

/** The box is asked again every 30 s: the same answer must not touch the list. */
const SAME_CONTENT = {
  equal: (one: unknown, other: unknown) => JSON.stringify(one) === JSON.stringify(other),
};

const FILTER_ICONS = { all: 'phosphorSquaresFour', recommendations: 'phosphorHeart' } as const;

/**
 * The places around the property (`docs/design/screens-inhouse/surroundings.md`):
 * filters, the list and, in its place, the one the guest opened. Leaving the
 * section destroys this component and with it every choice.
 */
@Component({
  selector: 'app-umgebung-module',
  imports: [LoadingSpinnerComponent, NgIcon, UmgebungListComponent, UmgebungPlaceComponent],
  templateUrl: './umgebung-module.component.html',
  styleUrl: './umgebung-module.component.css',
})
export class UmgebungModuleComponent {
  readonly content = input.required<UmgebungScreen>();
  readonly live = input<LiveState>(LIVE_WAITING);
  /** Not used: every place is in the basic view. */
  readonly narrow = input<LiveNarrow>(() => undefined);

  protected readonly texts = computed(() => this.content().texts);

  /** `UMGEBUNG_LIVE` parsed it. What is known stays while changed content is waiting for its data. */
  private readonly surroundings = linkedSignal<LiveState, Surroundings | null>({
    source: this.live,
    computation: ({ data, receivedAt }, previous) =>
      (data as Surroundings | null) ?? (receivedAt === null ? (previous?.value ?? null) : null),
    ...SAME_CONTENT,
  });

  private readonly now = signal(Date.now());
  private readonly timeZone = computed(() => this.surroundings()?.timeZone ?? null);
  private readonly momentAt = computed(() => momentIn(this.timeZone()));
  protected readonly moment = computed(() => this.momentAt()(this.now()), SAME_CONTENT);
  private readonly today = computed(() => this.moment().date);

  private readonly places = computed(
    () => guestPlaces(this.surroundings()?.places ?? [], this.content().extras, this.today()),
    SAME_CONTENT,
  );

  protected readonly view = computed<'ready' | 'loading' | 'unavailable'>(() => {
    if (this.places().length > 0) {
      return 'ready';
    }
    const { data, receivedAt, failed } = this.live();
    const waiting = data === null ? receivedAt === null : this.surroundings()?.loading === true;
    return waiting && !failed ? 'loading' : 'unavailable';
  });

  /** An object, so that every choice, also of the same filter, starts a list of its own. */
  protected readonly chosen = signal<{ readonly filter: Filter }>({ filter: 'all' });
  private readonly available = computed(
    () => filtersOf(this.places(), this.content().categories),
    SAME_CONTENT,
  );
  /** Everything once the chosen one has no places any more. */
  private readonly filter = computed<Filter>(() => {
    const { filter } = this.chosen();
    return this.available().includes(filter) ? filter : 'all';
  });
  protected readonly filters = computed(() =>
    this.available().map((key) => ({
      key,
      label: this.texts()[key],
      icon: key === 'all' || key === 'recommendations' ? FILTER_ICONS[key] : CATEGORIES[key].icon,
      chosen: key === this.filter(),
    })),
  );
  protected readonly shown = computed(() =>
    this.places().filter((place) => matches(place, this.filter())),
  );

  private readonly openId = signal<string | null>(null);
  /** None or one: a list, so that each place gets a view of its own. */
  protected readonly open = computed(() => this.places().filter(({ id }) => id === this.openId()));

  /** More places are on their way. */
  protected readonly loadingMore = computed(() => {
    const { pending, offline } = this.live();
    return pending === true && offline !== true;
  });

  private readonly date = computed(() => {
    const { loadedAt = null } = this.surroundings() ?? {};
    return (
      loadedAt &&
      new Intl.DateTimeFormat(this.texts().locale, {
        dateStyle: 'long',
        timeZone: this.timeZone() ?? undefined,
      }).format(loadedAt)
    );
  });
  /** The map data's; the manager's own places need no source. */
  protected readonly source = computed(() => this.dated(this.texts().source));
  protected readonly hoursNote = computed(
    () => this.dated(this.texts().hoursAsOf) ?? this.texts().hoursNote,
  );

  constructor() {
    const timer = setInterval(() => this.now.set(Date.now()), TICK_MS);
    inject(DestroyRef).onDestroy(() => clearInterval(timer));
  }

  protected choose(filter: Filter): void {
    this.chosen.set({ filter });
    this.close();
  }

  protected show(id: string): void {
    this.openId.set(id);
  }

  protected close(): void {
    this.openId.set(null);
  }

  private dated(text: string): string | null {
    const date = this.date();
    return date ? fill(text, { date }) : null;
  }
}
