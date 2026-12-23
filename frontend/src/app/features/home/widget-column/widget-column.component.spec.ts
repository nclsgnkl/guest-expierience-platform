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
import { ModuleDataStore, contentKey } from '../../../core/guest/module-data.store';
import { HomeReturnService } from '../../../core/home-return/home-return.service';
import { REGISTERED_ICONS } from '../../../core/icons/registered-icons';
import {
  GUEST_MODULES,
  type LiveSource,
  type LiveState,
  type ModuleDefinition,
} from '../../../core/modules/module-api';
import { WidgetListDirective } from '../../../core/modules/widget-list.directive';
import { PREFERENCE_GATEWAY } from '../../../core/preferences/preference-gateway';
import { RETURN_MS, WidgetColumnComponent } from './widget-column.component';

@Component({ template: '{{ content().note }}: {{ live().data?.value }}' })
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
  moduleOf('live', { component: LiveWidgetComponent, height: 20, live: SOURCE }),
  moduleOf('list', { component: ListWidgetComponent, height: 15 }),
  moduleOf('broken', { component: BrokenWidgetComponent, height: 10 }),
  moduleOf('source', { component: LiveWidgetComponent, height: 10, live: THROWING }),
];

const DATA_URL = '/api/guest/widgets/live/main/data';

@Injectable()
class HomeReturnDouble {
  readonly homeResets = signal(0);
}

describe('WidgetColumnComponent', () => {
  const connection = signal<ConnectionState>('ONLINE');
  const contents = signal<Record<string, { note: string } | null>>({});
  const chosen = signal<string[]>([]);
  const navigateByUrl = vi.fn();
  const failed = vi.fn();
  let http: HttpTestingController;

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
      getPropertyValue: () => '',
    } as unknown as CSSStyleDeclaration);
    localStorage.clear();
    navigateByUrl.mockClear();
    failed.mockClear();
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
          .map(([key, content]) => [`${key}/main`, contentKey(content)]),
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
          useValue: { connection, refresh: async () => undefined },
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
                })),
              },
            }),
            moduleContent: (id: string) => contents()[id] ?? null,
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

  it('opens the section with the arrow only, never with a tap on the content', async () => {
    const column = await open('list');

    column.element.querySelector<HTMLElement>('.widget__body li')!.click();
    expect(navigateByUrl).not.toHaveBeenCalled();

    column.element.querySelector<HTMLElement>('button[aria-label="T-list öffnen"]')!.click();
    expect(navigateByUrl).toHaveBeenCalledWith('/list');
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

    it('does nothing at the top', async () => {
      const column = await open('live', 'list', 'broken', 'source');

      reset();
      await column.settle();

      expect(column.view.classList).not.toContain('widget-column__view--returning');
    });
  });
});
