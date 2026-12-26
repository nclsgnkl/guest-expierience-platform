import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import {
  Component,
  ErrorHandler,
  Injectable,
  input,
  provideZonelessChangeDetection,
  signal,
} from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { provideIcons } from '@ng-icons/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DeviceTokenStore } from '../../../core/api/device-token.store';
import { provideGuestApi } from '../../../core/api/provide-guest-api';
import { PropertyContentService } from '../../../core/content/property-content.service';
import { GuestDataService, type ConnectionState } from '../../../core/guest/guest-data.service';
import { LIVE_INTERVAL_MS } from '../../../core/guest/guest-live.service';
import { ModuleDataStore, widgetContentKey } from '../../../core/guest/module-data.store';
import { HomeReturnService } from '../../../core/home-return/home-return.service';
import { REGISTERED_ICONS } from '../../../core/icons/registered-icons';
import { jumpWith } from '../../../core/modules/jump';
import {
  GUEST_MODULES,
  type LiveSource,
  type LiveState,
  type ModuleDefinition,
} from '../../../core/modules/module-api';
import { WidgetListDirective } from '../../../core/modules/widget-list.directive';
import { PREFERENCE_GATEWAY } from '../../../core/preferences/preference-gateway';
import { NOTICE_MS } from '../widget-frame/widget-frame.component';
import { RETURN_MS, WidgetColumnComponent } from './widget-column.component';

@Component({
  template: '{{ content().note }}: {{ live().data?.value ?? live().chosen?.["stop"]?.[0] }}',
})
class LiveWidgetComponent {
  readonly content = input.required<{ note: string }>();
  readonly live = input.required<LiveState<{ value: string }>>();
}

@Component({
  imports: [WidgetListDirective],
  template: '<ul appWidgetList><li>{{ content().note }}</li></ul>',
})
class ListWidgetComponent {
  readonly content = input.required<{ note: string }>();
}

@Component({ template: '{{ broken().text }}' })
class BrokenWidgetComponent {
  readonly content = input.required<object>();
  protected broken(): { text: string } {
    throw new Error('broken widget');
  }
}

const SOURCE: LiveSource = { parse: (data) => data };
const THROWING: LiveSource = {
  parse: (data) => data,
  ready: () => {
    throw new Error('broken source');
  },
};

/** One module per widget, as each has content of its own. */
function moduleOf(key: string, widget: NonNullable<ModuleDefinition['widgets']>[string]) {
  return {
    key,
    parse: (view) => view as object,
    resolve: (content) => content,
    component: class {},
    widgets: { main: widget },
  } satisfies ModuleDefinition as ModuleDefinition;
}

const MODULES = [
  moduleOf('live', {
    component: LiveWidgetComponent,
    height: 20,
    live: SOURCE,
    jumpParams: (data) => ({ value: (data as { value: string }).value }),
  }),
  moduleOf('list', { component: ListWidgetComponent, height: 15 }),
  moduleOf('broken', { component: BrokenWidgetComponent, height: 10 }),
  moduleOf('source', { component: LiveWidgetComponent, height: 10, live: THROWING }),
];

const DATA_URL = '/api/guest/widgets/live/main/data';
const SETTINGS_URL = '/api/guest/widgets/live/main/settings';

const label = (text: string) => ({ de: text });
const SETTINGS = {
  fields: [
    {
      name: 'stop',
      kind: 'single',
      label: label('Haltestelle'),
      choices: ['a', 'b'].map((value) => ({ value, label: label(`Halt ${value}`) })),
    },
    {
      name: 'lines',
      kind: 'multiple',
      label: label('Linien'),
      dependsOn: 'stop',
      choices: [{ value: '7', label: label('7'), availableFor: ['a', 'b'] }],
    },
  ],
  values: { stop: ['a'], lines: ['7'] },
};

@Injectable()
class HomeReturnDouble {
  readonly homeResets = signal(0);
}

describe('WidgetColumnComponent', () => {
  const connection = signal<ConnectionState>('ONLINE');
  const contents = signal<Record<string, { note: string } | null>>({});
  const chosen = signal<string[]>([]);
  const version = signal<string | null>(null);
  /** The content request after saving; it brings the new version. */
  const refreshAnew = vi.fn(async () => {
    version.set('v2');
    admit();
  });
  /** What was turned, from and to which angle, or `reversed` on the way. */
  const turns: string[][] = [];
  let endTurn: () => void;
  const navigateByUrl = vi.fn();
  const failed = vi.fn();
  let http: HttpTestingController;
  /** jsdom has no tokens: without this it is as under reduced motion. */
  let moving: boolean;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({
      height: 752,
    } as DOMRect);
    // jsdom resolves no lengths: 700 px for the widgets, less the strip
    vi.spyOn(globalThis, 'getComputedStyle').mockReturnValue({
      paddingTop: '52px',
      fontSize: '16px',
      rowGap: '12px',
      getPropertyValue: (name: string) => (moving && name === '--motion-flip' ? '450ms' : ''),
    } as unknown as CSSStyleDeclaration);
    localStorage.clear();
    navigateByUrl.mockClear();
    failed.mockClear();
    moving = false;
    turns.length = 0;
    version.set(null);
    refreshAnew.mockClear();
    connection.set('ONLINE');
    contents.set({ live: { note: 'live' }, list: { note: 'list' } });
    TestBed.resetTestingModule();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    TestBed.inject(DeviceTokenStore).clear();
  });

  const admit = (stay = 'anna') =>
    TestBed.inject(ModuleDataStore).admit(
      stay,
      new Map(
        Object.entries(contents())
          .filter(([, content]) => content !== null)
          .map(([key, content]) => [`${key}/main`, widgetContentKey(content, version())]),
      ),
    );

  async function open(...widgets: string[]) {
    chosen.set(widgets);
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideGuestApi(),
        provideHttpClientTesting(),
        provideIcons(REGISTERED_ICONS),
        { provide: ErrorHandler, useValue: { handleError: failed } },
        { provide: Router, useValue: { navigateByUrl } },
        { provide: HomeReturnService, useClass: HomeReturnDouble },
        { provide: GUEST_MODULES, useValue: MODULES },
        {
          provide: GuestDataService,
          useValue: {
            connection,
            payload: () => ({ occupancy: 'OCCUPIED', stayKey: 'stay-anna' }),
            refresh: async () => undefined,
            refreshAnew,
          },
        },
        {
          provide: PropertyContentService,
          useValue: {
            property: () => ({
              menuItems: MODULES.map(({ key }) => ({
                id: key,
                route: `/${key}`,
                module: contents()[key] ?? null,
              })),
              home: {
                widgets: chosen().map((module) => ({
                  module,
                  widget: 'main',
                  title: `T-${module}`,
                  settingsVersion: version(),
                })),
              },
            }),
            moduleContent: (id: string) => contents()[id] ?? null,
            text: (value: Record<string, string>) => value['de'],
          },
        },
        { provide: PREFERENCE_GATEWAY, useValue: { load: () => Promise.resolve(null) } },
      ],
    });
    TestBed.inject(DeviceTokenStore).set('token');
    http = TestBed.inject(HttpTestingController);
    admit();
    const fixture = TestBed.createComponent(WidgetColumnComponent);
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    const settle = async (ms = 0) => {
      await vi.advanceTimersByTimeAsync(ms);
      fixture.detectChanges();
    };
    await settle();
    const view = element.querySelector<HTMLElement>('.widget-column__view')!;
    return {
      element,
      view,
      settle,
      text: (i: number) => element.querySelectorAll('.widget__body')[i]!.textContent!.trim(),
      strip: () => element.querySelector('.widget-column__more'),
      async scroll(top: number) {
        view.scrollTop = top;
        view.dispatchEvent(new Event('scroll'));
        await settle();
      },
      async answer(value: string) {
        http.expectOne(DATA_URL).flush({ value });
        await settle();
      },
    };
  }

  it('draws the widgets in their order, each with its title and data', async () => {
    const column = await open('list', 'live');
    await column.answer('one');

    const titles = [...column.element.querySelectorAll('h2')].map((title) => title.textContent);
    expect(titles).toEqual(['T-list', 'T-live']);
    expect(column.text(0)).toBe('list');
    expect(column.text(1)).toBe('live: one');
  });

  const jumpOf = (params: object | null) =>
    jumpWith({ params, from: null, epoch: TestBed.inject(ModuleDataStore).epoch() });

  it('opens the section with the arrow only, never with a tap on the content', async () => {
    const column = await open('list');

    column.element.querySelector<HTMLElement>('.widget__body li')!.click();
    expect(navigateByUrl).not.toHaveBeenCalled();

    column.element.querySelector<HTMLElement>('button[aria-label="T-list öffnen"]')!.click();
    expect(navigateByUrl).toHaveBeenCalledWith('/list', jumpOf(null));
  });

  it('hands over what it shows to the section, nothing while it shows nothing', async () => {
    const column = await open('live');
    const jump = () =>
      column.element.querySelector<HTMLElement>('button[aria-label="T-live öffnen"]')!.click();
    jump();
    expect(navigateByUrl).toHaveBeenLastCalledWith('/live', jumpOf(null));

    await column.answer('one');
    jump();
    expect(navigateByUrl).toHaveBeenLastCalledWith('/live', jumpOf({ value: 'one' }));
  });

  it('asks for nothing without content, says so, and shows the data once there is some', async () => {
    contents.set({ live: null, list: { note: 'list' } });
    const column = await open('live', 'list');
    http.expectNone(DATA_URL);
    expect(column.text(0)).toBe('Noch nichts eingerichtet');
    expect(column.text(1)).toBe('list');

    contents.set({ live: { note: 'new' } });
    admit();
    await column.settle();
    await column.answer('one');
    expect(column.text(0)).toBe('new: one');
  });

  it('keeps the rest of the column when a widget or its source is broken', async () => {
    contents.update((all) => ({ ...all, broken: { note: '' }, source: { note: '' } }));
    const column = await open('broken', 'source', 'live');
    http.expectOne('/api/guest/widgets/source/main/data').flush({ value: 'x' });
    await column.answer('one');

    expect(column.text(0)).toBe('Gerade nicht verfügbar');
    expect(column.text(1)).toBe('Gerade nicht verfügbar');
    expect(column.text(2)).toBe('live: one');

    await column.settle(LIVE_INTERVAL_MS);
    http.expectOne('/api/guest/widgets/source/main/data').flush({ value: 'x' });
    await column.answer('two');
    expect(column.text(2)).toBe('live: two');
  });

  it('keeps showing its data without the box, and asks again once it is back', async () => {
    const column = await open('live');
    await column.answer('one');

    connection.set('STALE');
    await column.settle();
    expect(column.text(0)).toBe('live: one');

    connection.set('ONLINE');
    await column.settle();
    await column.answer('two');
    expect(column.text(0)).toBe('live: two');
  });

  it('starts over with the next guest', async () => {
    const column = await open('live');
    await column.answer('one');

    admit('ben');
    await column.settle();

    expect(column.text(0)).toBe('Wird geladen …');
    expect(http.match(DATA_URL)).not.toHaveLength(0);
  });

  it('says how many follow, only when not all fit, and nothing at the end', async () => {
    const column = await open('live', 'list');
    expect(column.strip()).toBeNull();

    chosen.set(['live', 'list', 'source', 'broken']); // 320, 240, 160 and 160 px
    await column.settle();
    expect(column.strip()!.textContent).toContain('2 weitere');

    await column.scroll(100);
    expect(column.strip()!.textContent).toContain('1 weiteres');

    await column.scroll(332);
    expect(column.strip()!.classList).toContain('widget-column__more--end');
  });

  it('lets a list scroll only while its widget is fully visible', async () => {
    const column = await open('live', 'broken', 'list', 'source');
    const frame = column.element.querySelectorAll('app-widget-frame')[2]!;
    expect(frame.hasAttribute('data-partial')).toBe(true);

    await column.scroll(332);
    expect(frame.hasAttribute('data-partial')).toBe(false);
  });

  describe('the settings of a widget', () => {
    beforeEach(() => {
      version.set('v1');
      Element.prototype.animate = vi.fn(function (this: Element, keyframes) {
        turns.push((keyframes as Keyframe[]).map(({ transform }) => String(transform)));
        const finished = new Promise<void>((resolve) => (endTurn = resolve));
        const reverse = () => turns.push(['reversed']);
        return { finished, reverse, cancel: () => undefined } as unknown as Animation;
      });
    });

    afterEach(() => Reflect.deleteProperty(Element.prototype, 'animate'));

    /** Two widgets, the first with its settings opened, but not there yet. */
    async function tapSettings() {
      const column = await open('live', 'list');
      await column.answer('one');
      const [frame, other] = column.element.querySelectorAll('app-widget-frame');
      const button = (name: string) =>
        [...frame!.querySelectorAll('button')].find(
          (button) =>
            button.textContent!.trim() === name || button.getAttribute('aria-label') === name,
        )!;
      const tap = async (name: string) => {
        button(name).click();
        await column.settle();
      };
      await tap('T-live: Einstellungen');
      const request = http.expectOne(SETTINGS_URL);
      return {
        ...column,
        button,
        tap,
        request,
        async arrive(answer: object = SETTINGS, status = 200) {
          request.flush(answer, { status, statusText: 'x' });
          await column.settle();
        },
        async endTurn() {
          endTurn();
          await column.settle();
        },
        loading: () => frame!.querySelector('.settings__loading') !== null,
        status: () => frame!.querySelector('.widget__status')!.textContent!.trim(),
        side: () => frame!.querySelector<HTMLElement>('app-widget-settings'),
        front: () => frame!.querySelector<HTMLElement>('.widget__front')!,
        other: other as HTMLElement,
        notice: () => frame!.querySelector('.widget__notice')?.textContent?.trim() ?? null,
        async saved(status = 204) {
          http
            .expectOne({ url: SETTINGS_URL, method: 'PUT' })
            .flush(null, { status, statusText: 'x' });
          await column.settle();
        },
      };
    }

    async function openSettings(answer: object = SETTINGS) {
      const column = await tapSettings();
      await column.arrive(answer);
      return column;
    }

    it('open with the other side and the other widgets inert', async () => {
      const column = await openSettings();

      expect(column.side()!.textContent).toContain('Haltestelle');
      expect(column.side()!.inert).toBe(false);
      expect(column.front().inert).toBe(true);
      expect(column.other.inert).toBe(true);
      expect(column.view.classList).toContain('widget-column__view--held');

      await column.tap('Fertig');
      expect(column.side()).toBeNull();
      expect(column.front().inert).toBe(false);
      expect(column.other.inert).toBe(false);
      expect(column.view.classList).not.toContain('widget-column__view--held');
    });

    it('turn by 180° and exactly back, neither side usable meanwhile', async () => {
      moving = true;
      const column = await openSettings();
      const unusable = () => column.side()!.inert && column.front().inert;
      expect(turns).toEqual([['rotateY(0deg)', 'rotateY(180deg)']]);
      expect(unusable()).toBe(true);
      endTurn();
      await column.settle();
      expect(column.side()!.inert).toBe(false);

      await column.tap('Fertig');
      expect(turns.slice(1)).toEqual([['rotateY(180deg)', 'rotateY(0deg)']]);
      expect(unusable()).toBe(true);
      endTurn();
      await column.settle();
      expect(column.side()).toBeNull();
    });

    it('are saved with "done", then the front waits for the new data', async () => {
      const column = await openSettings();
      await column.tap('Halt b');
      await column.tap('Fertig');

      expect(column.button('Fertig').querySelector('app-loading-spinner')).not.toBeNull();
      expect(column.side()!.inert).toBe(true);
      const put = http.match({ url: SETTINGS_URL, method: 'PUT' });
      expect(put[0]!.request.body).toEqual({
        stayKey: 'stay-anna',
        values: { stop: ['b'], lines: ['7'] },
      });
      put[0]!.flush(null, { status: 204, statusText: 'x' });
      await column.settle();

      expect(column.side()).toBeNull();
      expect(column.text(0)).toBe('live: b');
      expect(column.notice()).toBeNull();
      await column.answer('two');
      expect(column.text(0)).toBe('live: two');
    });

    it('go back to the data there is when the content does not catch up after saving', async () => {
      refreshAnew.mockImplementationOnce(async () => undefined);
      const column = await openSettings();
      await column.tap('Halt b');
      await column.tap('Fertig');
      await column.saved();
      expect(column.text(0)).toBe('live: one');
    });

    it('write nothing without a change', async () => {
      const column = await openSettings();
      await column.tap('Fertig');
      http.expectNone({ url: SETTINGS_URL, method: 'PUT' });
      expect(column.side()).toBeNull();
      expect(column.notice()).toBeNull();
    });

    it('turn back with a notice for 6 s when they could not be saved', async () => {
      moving = true;
      const column = await openSettings();
      endTurn();
      await column.settle();
      await column.tap('Halt b');
      await column.tap('Fertig');
      await column.saved(503);
      expect(turns.at(-1)).toEqual(['rotateY(180deg)', 'rotateY(0deg)']);
      endTurn();
      await column.settle();

      expect(column.text(0)).toBe('live: one');
      expect(column.notice()).toBe('Nicht gespeichert');
      await column.settle(NOTICE_MS);
      expect(column.notice()).toBeNull();
    });

    const UNAVAILABLE = 'Einstellungen gerade nicht verfügbar';

    it('turn at once and only once, whatever the network does', async () => {
      moving = true;
      const column = await tapSettings();
      expect(turns).toEqual([['rotateY(0deg)', 'rotateY(180deg)']]);

      await column.tap('T-live: Einstellungen');
      http.expectNone(SETTINGS_URL);
      expect(turns).toHaveLength(1);
    });

    it('show that they load until they are there, with a way to close', async () => {
      moving = true;
      const column = await tapSettings();
      expect(column.status()).toBe('');
      await column.endTurn();
      expect(column.side()!.inert).toBe(false);
      expect(column.front().inert).toBe(true);
      expect(column.side()!.textContent).toContain('T-live');
      expect(column.loading()).toBe(true);
      expect(column.status()).toBe('Wird geladen …');
      expect(document.activeElement).toBe(column.side());

      await column.settle(2_000);
      await column.arrive();
      expect(column.loading()).toBe(false);
      expect(column.status()).toBe('');
      expect(column.button('Halt a').getAttribute('aria-checked')).toBe('true');
      expect(turns).toHaveLength(1);
    });

    it('come in during the turn, usable once it has ended', async () => {
      moving = true;
      const column = await tapSettings();
      await column.settle(300);
      await column.arrive();
      expect(column.loading()).toBe(false);
      expect(column.button('Halt a')).toBeDefined();
      expect(column.side()!.inert).toBe(true);

      await column.endTurn();
      expect(column.side()!.inert).toBe(false);
      expect(turns).toHaveLength(1);
    });

    it('turn back with a notice when they cannot be had', async () => {
      moving = true;
      const column = await tapSettings();
      await column.endTurn();
      await column.arrive({}, 503);
      expect(turns.at(-1)).toEqual(['rotateY(180deg)', 'rotateY(0deg)']);
      await column.endTurn();

      expect(column.side()).toBeNull();
      expect(column.notice()).toBe(UNAVAILABLE);
      expect(column.status()).toBe(UNAVAILABLE);
      expect(document.activeElement).toBe(column.button('T-live: Einstellungen'));
    });

    it('turn back from halfway when that shows during the turn', async () => {
      moving = true;
      const column = await tapSettings();
      await column.arrive({}, 503);
      expect(turns.slice(1)).toEqual([['reversed']]);
      await column.endTurn();

      expect(column.side()).toBeNull();
      expect(column.front().inert).toBe(false);
      expect(column.notice()).toBe(UNAVAILABLE);

      await column.tap('T-live: Einstellungen');
      expect(turns.at(-1)).toEqual(['rotateY(0deg)', 'rotateY(180deg)']);
    });

    it('can be closed while they load; the late answer then changes nothing', async () => {
      const column = await tapSettings();
      await column.tap('Fertig');
      expect(column.side()).toBeNull();
      http.expectNone({ url: SETTINGS_URL, method: 'PUT' });

      await column.tap('T-live: Einstellungen');
      const second = http.match(SETTINGS_URL).at(-1)!;
      await column.arrive({}, 503);
      expect(column.side()).not.toBeNull();
      expect(column.loading()).toBe(true);
      expect(column.notice()).toBeNull();

      second.flush(SETTINGS);
      await column.settle();
      expect(column.button('Halt a')).toBeDefined();
    });

    it('turn back when the box is gone while they load; the late answer changes nothing', async () => {
      const column = await tapSettings();
      connection.set('STALE');
      await column.settle();
      expect(column.side()).toBeNull();
      expect(column.notice()).toBe(UNAVAILABLE);

      await column.arrive();
      expect(column.side()).toBeNull();
    });

    it('stay gone with the guest who opened them, also when they arrive late', async () => {
      moving = true;
      const column = await tapSettings();
      admit('ben');
      await column.settle();
      await column.arrive();
      await column.endTurn();
      expect(column.element.querySelector('app-widget-settings')).toBeNull();
      expect(column.view.classList).not.toContain('widget-column__view--held');
    });

    it('stay closed while the box does not know the lines: saving would delete them', async () => {
      const [stop, lines] = SETTINGS.fields;
      const column = await openSettings({
        fields: [stop, { ...lines, choices: null }],
        values: { stop: ['a'], lines: [] },
      });
      expect(column.side()).toBeNull();
      expect(column.notice()).toBe('Einstellungen gerade nicht verfügbar');
    });

    it('keep what was chosen while the content changes behind them', async () => {
      const column = await openSettings();
      await column.tap('Halt b');
      version.set('v2'); // another device was faster
      admit();
      await column.settle();
      expect(column.button('Halt b').getAttribute('aria-checked')).toBe('true');
    });

    it('are locked without the box; "done" then says that nothing was saved', async () => {
      const column = await openSettings();
      await column.tap('Halt b');
      connection.set('STALE');
      await column.settle();
      expect(column.button('Halt a').disabled).toBe(true);

      await column.tap('Fertig');
      http.expectNone({ url: SETTINGS_URL, method: 'PUT' });
      expect(column.side()).toBeNull();
      expect(column.notice()).toBe('Nicht gespeichert');
    });

    it('can only be looked at in the preview of the manager', async () => {
      vi.spyOn(window, 'parent', 'get').mockReturnValue({} as Window);
      const column = await openSettings();
      expect(column.button('Halt b').disabled).toBe(true);
      await column.tap('Halt b');

      await column.tap('Fertig');
      http.expectNone({ url: SETTINGS_URL, method: 'PUT' });
      expect(column.side()).toBeNull();
      expect(column.notice()).toBeNull();
    });

    it('are gone with the guest, and with the widget', async () => {
      const column = await openSettings();
      admit('ben');
      await column.settle();
      expect(column.element.querySelector('app-widget-settings')).toBeNull();
      expect(column.view.classList).not.toContain('widget-column__view--held');

      http.match(DATA_URL);
      const again = column.element.querySelector<HTMLElement>(
        'button[aria-label="T-live: Einstellungen"]',
      )!;
      again.click();
      http.expectOne(SETTINGS_URL).flush(SETTINGS);
      await column.settle();
      expect(column.element.querySelector('app-widget-settings')).not.toBeNull();
      chosen.set(['list']);
      await column.settle();
      expect(column.view.classList).not.toContain('widget-column__view--held');
    });
  });

  describe('when nobody has touched the kiosk for a while', () => {
    const reset = () =>
      (TestBed.inject(HomeReturnService) as unknown as HomeReturnDouble).homeResets.update(
        (count) => count + 1,
      );

    afterEach(() => Reflect.deleteProperty(globalThis, 'matchMedia'));

    it('goes back to the top in 250 ms, takes no touches meanwhile, and snaps again', async () => {
      const column = await open('live', 'list', 'broken', 'source');
      const list = column.element.querySelector('.widget-list')!;
      list.scrollTop = 50;
      await column.scroll(320);

      reset();
      await column.settle(RETURN_MS / 2);
      expect(column.view.scrollTop).toBeGreaterThan(0);
      expect(column.view.scrollTop).toBeLessThan(320);
      expect(column.view.classList).toContain('widget-column__view--returning');

      await column.settle(RETURN_MS / 2 + 20);
      expect(column.view.scrollTop).toBe(0);
      expect(column.view.classList).not.toContain('widget-column__view--returning');
      expect(list.scrollTop).toBe(0);
    });

    it('jumps there under reduced motion', async () => {
      Object.defineProperty(globalThis, 'matchMedia', {
        value: () => ({ matches: true, addEventListener() {}, removeEventListener() {} }),
        configurable: true,
      });
      const column = await open('live', 'list', 'broken', 'source');
      await column.scroll(320);

      reset();
      await column.settle();

      expect(column.view.scrollTop).toBe(0);
    });

    it('turns open settings back without saving, only then goes to the top', async () => {
      version.set('v1');
      const column = await open('list', 'live', 'broken', 'source');
      await column.answer('one');
      await column.scroll(252);
      column.element
        .querySelector<HTMLElement>('button[aria-label="T-live: Einstellungen"]')!
        .click();
      http.expectOne(SETTINGS_URL).flush(SETTINGS);
      await column.settle();
      const side = () => column.element.querySelector('app-widget-settings');
      [...side()!.querySelectorAll('button')][1]!.click();
      moving = true;
      Element.prototype.animate = vi.fn(function (this: Element) {
        const finished = new Promise<void>((resolve) => (endTurn = resolve));
        return { finished, cancel: () => undefined } as unknown as Animation;
      });

      reset();
      await column.settle(100);
      expect(Element.prototype.animate).toHaveBeenCalledOnce();
      expect(side()).not.toBeNull();
      expect(column.view.scrollTop).toBe(252);

      endTurn();
      await column.settle(RETURN_MS + 50);
      Reflect.deleteProperty(Element.prototype, 'animate');
      expect(side()).toBeNull();
      expect(column.view.scrollTop).toBe(0);
      http.expectNone({ url: SETTINGS_URL, method: 'PUT' });
    });

    it('turns back settings that still load', async () => {
      version.set('v1');
      const column = await open('live', 'list', 'broken', 'source');
      await column.answer('one');
      column.element
        .querySelector<HTMLElement>('button[aria-label="T-live: Einstellungen"]')!
        .click();
      await column.settle();

      reset();
      await column.settle();
      http.expectOne(SETTINGS_URL).flush(SETTINGS);
      await column.settle();
      expect(column.element.querySelector('app-widget-settings')).toBeNull();
    });

    it('does nothing at the top', async () => {
      const column = await open('live', 'list', 'broken', 'source');

      reset();
      await column.settle();

      expect(column.view.classList).not.toContain('widget-column__view--returning');
    });
  });
});
