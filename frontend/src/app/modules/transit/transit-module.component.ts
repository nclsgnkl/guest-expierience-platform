import {
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  signal,
  untracked,
} from '@angular/core';

import { LoadingSpinnerComponent, spinning } from '../../core/modules/loading-spinner.component';
import type { JumpParams } from '../../core/modules/jump';
import { ModuleLinkComponent } from '../../core/modules/module-link.component';
import {
  LIVE_WAITING,
  locked,
  sameQuery,
  type LiveNarrow,
  type LiveQuery,
  type LiveState,
} from '../../core/modules/module-api';
import {
  REALTIME_MAX_AGE_MS,
  asPlanned,
  clockTime,
  findAgain,
  hasLeft,
  lineNames,
  stopTime,
  targets,
  toRow,
  upcoming,
  vehicle,
  type Target,
} from './departures';
import { reached } from './from-time';
import { TransitFilterComponent } from './transit-filter.component';
import { TransitRouteComponent } from './transit-route.component';
import { TransitStopsComponent } from './transit-stops.component';
import type { Board, StopLines, TransitScreen, TransitStop } from './transit.definition';

/** How often countdowns move on between two answers. */
const TICK_MS = 10_000;

/** What the guest can choose; everything `null` is the basic view. */
interface Choice {
  readonly stops: readonly string[] | null;
  readonly line: string | null;
  readonly from: string | null;
  readonly picked: Target | null;
}

const BASIC: Choice = { stops: null, line: null, from: null, picked: null };

function queryOf({ stops, line, from, picked }: Choice): LiveQuery {
  return {
    ...(stops !== null && { stops: stops.join(',') }),
    ...(line !== null && { line }),
    ...(from !== null && { from }),
    ...(picked !== null && { to: picked.station }),
  };
}

/** The wanted keys that are still stored, in list order; `null` for the default. */
function choiceOf(
  stops: readonly TransitStop[],
  wanted: readonly string[] | null,
): readonly string[] | null {
  const kept = stops.map((stop) => stop.key).filter((key) => wanted?.includes(key));
  return kept.length === 0 || (kept.length === 1 && kept[0] === stops[0]!.key) ? null : kept;
}

/** The lines of each of some stops; `null` for one without data. */
type LinesOfStops = readonly (readonly string[] | null)[];

/** Whether `line` runs at these stops; `null` while one without data may still have it. */
function runsAt(line: string, stops: LinesOfStops): boolean | null {
  if (stops.some((lines) => lines?.includes(line))) {
    return true;
  }
  return stops.includes(null) ? null : false;
}

/** Whether `line` gets to the station, any does for `null`; `null` when the answer does not say. */
function gets(line: string | null, { lines }: Target): boolean | null {
  return line === null || (lines && lines.includes(line));
}

/**
 * The `transit` module's screen (`docs/design/screens-inhouse/transit.md`): the
 * next departures of the chosen stops, filters by line, direction and start
 * time, and the way of the chosen trip. The server narrows: it only sends the
 * next departures.
 */
@Component({
  selector: 'app-transit-module',
  imports: [
    LoadingSpinnerComponent,
    ModuleLinkComponent,
    TransitFilterComponent,
    TransitRouteComponent,
    TransitStopsComponent,
  ],
  templateUrl: './transit-module.component.html',
  styleUrl: './transit-module.component.css',
})
export class TransitModuleComponent {
  readonly content = input.required<TransitScreen>();
  readonly live = input<LiveState>(LIVE_WAITING);
  readonly narrow = input<LiveNarrow>(() => undefined);
  /** The stops to begin with, and the line, when a jump named some. */
  readonly params = input<JumpParams['transit'] | null>(null);

  private readonly tick = signal(0);

  /** `TRANSIT_LIVE` parsed it. */
  private readonly board = computed(() => this.live().data as Board | null);

  /** The server's time, carried forward by this device's clock. */
  protected readonly now = computed(() => {
    this.tick();
    const board = this.board();
    const receivedAt = this.live().receivedAt;
    return board && receivedAt !== null ? Date.now() + board.serverTime - receivedAt : Date.now();
  });

  /** Kept while an answer says nothing, so that the filters stay usable. */
  protected readonly timeZone = linkedSignal<string | null, string | null>({
    source: () => this.board()?.timeZone ?? null,
    computation: (zone, previous) => zone ?? previous?.value ?? null,
  });

  /** The guest's stops; `null` is the default, the first stored one. */
  private readonly choice = linkedSignal<readonly TransitStop[], readonly string[] | null>({
    source: () => this.content().stops,
    computation: (stops, previous) => {
      const params = untracked(this.params);
      return choiceOf(stops, previous ? previous.value : (params?.stops ?? null));
    },
  });

  protected readonly selectedStops = computed(
    () => this.choice() ?? [this.content().stops[0]!.key],
  );

  /** For the way to them on the map, and back here. */
  protected readonly jump = computed<JumpParams['transit']>(() => ({
    stops: this.selectedStops(),
  }));

  /** The lines of the stops, kept while an answer knows none. */
  protected readonly lines = linkedSignal<readonly StopLines[], readonly StopLines[]>({
    source: () => this.board()?.stops ?? [],
    computation: (stops, previous) =>
      stops.some((stop) => stop.lines !== null) ? stops : (previous?.value ?? []),
  });

  /** Stops the last answer has no data for; while the box loads, that is still open. */
  protected readonly withoutData = computed(() => {
    const board = this.board();
    return board === null || board.loading
      ? []
      : board.stops.filter((stop) => stop.lines === null).map((stop) => stop.key);
  });

  private readonly linesHere = computed(() => this.linesAt(this.selectedStops()));

  /** The chosen line; `null` is all, where it drops when it does not run at the chosen stops. */
  protected readonly line = linkedSignal<(line: string) => boolean | null, string | null>({
    source: () => {
      const stops = this.linesHere();
      return (line) => runsAt(line, stops);
    },
    computation: (runs, previous) => {
      const line = previous ? previous.value : untracked(() => this.namedLine());
      return line !== null && runs(line) === false ? null : line;
    },
  });

  /** The chosen one is among them even while its stop has no data. */
  protected readonly lineNames = computed(() => {
    const line = this.line();
    return lineNames([
      ...this.linesHere().map((lines) => lines ?? []),
      line === null ? [] : [line],
    ]);
  });

  protected readonly targets = computed(() => targets(this.board()?.destinations ?? []));

  /** The answer is for the chosen stops: its stations and their lines are theirs. */
  private readonly stationsHere = computed(
    () =>
      (this.board()?.asOf ?? null) !== null &&
      this.live().query?.['stops'] === queryOf({ ...BASIC, stops: this.choice() })['stops'],
  );

  /** All of them have data as well: it has all their stations. */
  private readonly stationsKnown = computed(
    () => this.stationsHere() && !this.linesHere().includes(null),
  );

  /**
   * The chosen direction; `null` is all, where it drops when the station is gone
   * or the chosen line does not get there.
   */
  protected readonly picked = linkedSignal<
    { offered: readonly Target[]; known: boolean; line: string | null },
    Target | null
  >({
    source: () => ({ offered: this.targets(), known: this.stationsKnown(), line: this.line() }),
    computation: ({ offered, known, line }, previous) => {
      const chosen = previous?.value ?? null;
      if (chosen === null) {
        return null;
      }
      const station = findAgain(offered, chosen);
      const target = offered.find((target) => target.station === station);
      if (!known) {
        return target ?? chosen;
      }
      return target && gets(line, target) !== false ? target : null;
    },
  });

  /**
   * The stations the chosen line gets to. `null` without one, or when the answer
   * cannot tell: the line may only run at a stop without data.
   */
  protected readonly matchingTargets = computed(() => {
    const line = this.line();
    const targets = this.targets();
    if (line === null || !this.stationsHere() || !targets.some((target) => gets(line, target))) {
      return null;
    }
    const picked = this.picked();
    return targets.filter((target) => gets(line, target) || target === picked);
  });

  /** The lines that get to the chosen station; `null` as for the stations. */
  protected readonly matchingLines = computed(() => {
    const picked = this.picked();
    if (!picked?.lines || !this.stationsHere() || !this.targets().includes(picked)) {
      return null;
    }
    const chosen = this.line();
    return this.lineNames().filter((line) => gets(line, picked) || line === chosen);
  });

  /**
   * The chosen start time; `null` is now, where it returns once reached. Without
   * the box it stays: its departures are the ones there are.
   */
  protected readonly from = linkedSignal<{ now: number; offline: boolean }, string | null>({
    source: () => ({ now: this.now(), offline: this.offline() }),
    computation: ({ now, offline }, previous) => {
      const from = previous?.value ?? null;
      const zone = untracked(this.timeZone);
      if (offline) {
        return from;
      }
      return from !== null && zone !== null && !reached(from, now, zone) ? from : null;
    },
  });

  private readonly chosen = computed<Choice>(() => ({
    stops: this.choice(),
    line: this.line(),
    from: this.from(),
    picked: this.picked(),
  }));

  private readonly query = computed(() => queryOf(this.chosen()), { equal: sameQuery });

  protected readonly offline = computed(() => this.live().offline === true);

  /** Which single step back leads to the basic view: only that works without the box. */
  protected readonly locks = computed(() => {
    const lockedAfter = (change: Partial<Choice>) =>
      locked(this.live(), queryOf({ ...this.chosen(), ...change }));
    const line = this.line();
    const first = this.linesAt([this.content().stops[0]!.key]);
    const dropsLine = line !== null && runsAt(line, first) === false;
    return {
      firstStop: lockedAfter({ stops: null, ...(dropsLine && { line: null }) }),
      allLines: lockedAfter({ line: null }),
      allDirections: lockedAfter({ picked: null }),
      now: lockedAfter({ from: null }),
    };
  });

  /** Whether a filter is set; the choice of stops is none. */
  protected readonly filtered = computed(
    () => this.line() !== null || this.from() !== null || this.picked() !== null,
  );

  protected readonly state = computed<'ready' | 'loading' | 'unavailable'>(() => {
    const { receivedAt, failed, pending, query } = this.live();
    // what is held answers another choice, or the default changed and the content still lags
    const another = this.board()?.departures.some(
      (departure) => !this.selectedStops().includes(departure.stop),
    );
    if (another || !sameQuery(query, this.query())) {
      return failed ? 'unavailable' : 'loading';
    }
    if (this.age() !== null) {
      // an old answer with nothing left to catch says nothing about what is still coming
      const nothing = this.departures().every((departure) => hasLeft(departure, this.now()));
      if (nothing && (failed || this.offline() || this.old())) {
        return 'unavailable';
      }
      // a stop whose timetable is being loaded may turn out to have the line or station, or both
      const line = this.line();
      const picked = this.picked();
      const open =
        (line !== null && runsAt(line, this.linesHere()) === null) ||
        (picked !== null &&
          !this.stationsKnown() &&
          (!this.targets().includes(picked) || gets(line, picked) === false));
      return nothing && pending && open ? 'loading' : 'ready';
    }
    return pending || (receivedAt === null && !failed) ? 'loading' : 'unavailable';
  });

  private readonly waiting = spinning(() => this.state() === 'loading');

  /** What the screen shows: an answer waits for a spinner that has to stay. */
  protected readonly view = computed(() => (this.waiting() ? 'loading' : this.state()));

  private readonly format = computed(() =>
    stopTime(this.content().texts.locale, this.board()?.timeZone ?? null),
  );

  /** How old the departures are; `null` without any answer about them. */
  private readonly age = computed(() => {
    const asOf = this.board()?.asOf ?? null;
    return asOf === null ? null : this.now() - asOf;
  });

  private readonly old = computed(() => (this.age() ?? 0) > REALTIME_MAX_AGE_MS);

  private readonly departures = computed(() => {
    const departures = this.board()?.departures ?? [];
    return upcoming(this.old() ? departures.map(asPlanned) : departures, this.now());
  });

  protected readonly rows = computed(() => {
    const texts = this.content().texts;
    const sought = this.picked()?.station ?? null;
    // with several stops chosen, each row says where it leaves
    const several = this.selectedStops().length > 1;
    return this.departures().map((departure) =>
      toRow(
        departure,
        this.now(),
        this.format(),
        texts,
        sought,
        several ? this.stopName(departure.stop) : null,
      ),
    );
  });

  private readonly tapped = signal<string | null>(null);

  private readonly selected = computed(() => {
    const shown = this.departures();
    const toCatch = shown.filter((departure) => !hasLeft(departure, this.now()));
    return (
      shown.find((departure) => departure.id === this.tapped()) ??
      toCatch.find((departure) => !departure.cancelled) ??
      toCatch[0] ??
      null
    );
  });

  protected readonly selectedId = computed(() => this.selected()?.id ?? null);

  /** `null` when no listed trip has a known way: the list then stands alone. */
  protected readonly route = computed(() => {
    const trip = this.selected();
    if (!trip || !this.departures().some((departure) => departure.stops.length > 0)) {
      return null;
    }
    const sought = this.picked()?.station;
    const format = this.format();
    return {
      id: trip.id,
      line: trip.line,
      destination: trip.destination,
      ...vehicle(trip, this.content().texts),
      stop: this.stopName(trip.stop),
      departs: trip.cancelled ? null : clockTime(trip.scheduled, trip.expected, format),
      calls: trip.stops.map((stop) => ({
        name: stop.name,
        ...clockTime(stop.scheduled, stop.time, format),
        sought: stop.station === sought,
      })),
    };
  });

  /** Whether the last listed answer had a way, for the panels while loading. */
  private readonly hadRoute = linkedSignal<boolean | null, boolean>({
    source: () =>
      this.view() === 'ready' && this.rows().length > 0 ? this.route() !== null : null,
    computation: (has, previous) => has ?? previous?.value ?? true,
  });

  protected readonly routePanel = computed(() => {
    // read in every state, so that it is remembered
    const before = this.hadRoute();
    return this.view() === 'loading' ? before : this.view() === 'ready' && this.route() !== null;
  });

  constructor() {
    const timer = setInterval(() => this.tick.update((ticks) => ticks + 1), TICK_MS);
    inject(DestroyRef).onDestroy(() => clearInterval(timer));
    this.returnToAnswered();
    effect(() => this.narrow()(this.query()));
  }

  /** A choice the box no longer answers gives way to the one that is on the kiosk. */
  private returnToAnswered(): void {
    // before the first answer: the basic view, also after a jump to another stop
    let answered: { chosen: Choice; tapped: string | null } = {
      chosen: BASIC,
      tapped: null,
    };
    effect(() => {
      const { data, query } = this.live();
      const chosen = this.chosen();
      const tapped = this.tapped();
      if (data !== null && sameQuery(query, this.query())) {
        answered = { chosen, tapped };
      } else if (locked(this.live(), this.query())) {
        // the basic view is not given up: it is about to arrive from what is kept
        this.choice.set(answered.chosen.stops);
        this.line.set(answered.chosen.line);
        this.from.set(answered.chosen.from);
        this.picked.set(answered.chosen.picked);
        this.tapped.set(answered.tapped);
      }
    });
  }

  /** Of the jump; without its stops it says nothing. */
  private namedLine(): string | null {
    const { stops = [], line = null } = this.params() ?? {};
    return this.content().stops.some(({ key }) => stops.includes(key)) ? line : null;
  }

  private linesAt(keys: readonly string[]): LinesOfStops {
    return keys.map((key) => this.lines().find((stop) => stop.key === key)?.lines ?? null);
  }

  private stopName(key: string): string | null {
    return this.content().stops.find((stop) => stop.key === key)?.name ?? null;
  }

  protected chooseStops(keys: readonly string[]): void {
    this.choice.set(choiceOf(this.content().stops, keys));
    this.tapped.set(null);
  }

  protected pickLine(line: string | null): void {
    this.line.set(line);
    this.tapped.set(null);
  }

  protected pick(target: Target | null): void {
    this.picked.set(target);
    this.tapped.set(null);
  }

  protected startAt(from: string | null): void {
    this.from.set(from);
    this.tapped.set(null);
  }

  protected select(id: string): void {
    this.tapped.set(id);
  }
}
