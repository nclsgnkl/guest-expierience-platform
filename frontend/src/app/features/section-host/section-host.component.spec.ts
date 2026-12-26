import {
  Component,
  input,
  provideZonelessChangeDetection,
  signal,
  type WritableSignal,
} from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { ActivatedRoute, Router, UrlSegment, type Navigation } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { PropertyContentService } from '../../core/content/property-content.service';
import type { ResolvedMenuItem, ResolvedPropertyConfig } from '../../core/content/property.model';
import { GuestLiveService } from '../../core/guest/guest-live.service';
import { HomeReturnService } from '../../core/home-return/home-return.service';
import { jumpWith } from '../../core/modules/jump';
import {
  GUEST_MODULES,
  LIVE_WAITING,
  type LiveNarrow,
  type LiveQuery,
  type LiveState,
  type ModuleDefinition,
} from '../../core/modules/module-api';
import { PREFERENCE_GATEWAY } from '../../core/preferences/preference-gateway';
import { SectionHostComponent } from './section-host.component';

/**
 * The component behind every catalogue section route. The three outcomes a
 * guest can reach:
 *
 *   - the section has module content → its `<h1>` and the module's screen;
 *   - it has none → the placeholder's `section.comingSoon`;
 *   - no section claims the route → `section.unavailable`.
 */
@Component({ selector: 'app-note-module', template: '{{ content().note }}' })
class NoteModuleComponent {
  readonly content = input.required<{ note: string }>();
}

const NOTE_MODULE: ModuleDefinition = {
  key: 'info',
  parse: () => null,
  resolve: (content) => content,
  component: NoteModuleComponent,
};

@Component({
  selector: 'app-live-module',
  template: '{{ content().note }}: {{ live().data ?? "waiting" }}',
})
class LiveModuleComponent {
  readonly content = input.required<{ note: string }>();
  readonly live = input.required<LiveState>();
  readonly narrow = input.required<LiveNarrow>();
}

const LIVE_MODULE: ModuleDefinition = {
  key: 'surroundings',
  parse: () => null,
  resolve: (content) => content,
  component: LiveModuleComponent,
  live: { parse: (data) => data },
};

@Component({ template: 'opened with {{ params()?.place ?? "nothing" }}' })
class JumpModuleComponent {
  readonly content = input.required<object>();
  readonly params = input<{ place: string } | null>(null);
}

const JUMP_MODULE: ModuleDefinition = {
  key: 'karte',
  parse: () => null,
  resolve: (content) => content,
  component: JumpModuleComponent,
  parseParams(params) {
    const { place } = params as { place: string };
    return place.length > 1 ? { place } : null; // throws without one
  },
};

function item(id: string, route: string, module: object | null): ResolvedMenuItem {
  return { id, label: `${id}-Label`, icon: 'phosphorCircle', route, module };
}

const TEST_PROPERTY = {
  propertyName: 'Testhaus',
  logoAssetId: null,
  branding: null,
  menuItems: [
    item('home', '', null),
    item('info', '/info', { note: 'Meeresrauschen-77' }),
    item('surroundings', '/surroundings', null),
  ],
  settings: item('einstellungen', '/einstellungen', null),
  settingsConfig: {
    languages: [{ code: 'de', shortLabel: 'DE', label: 'Deutsch', locale: 'de-DE' }],
    defaultLanguage: 'de',
    appearances: [{ mode: 'light', icon: 'phosphorSun' }],
    defaultAppearance: 'light',
  },
  standbyHeadline: 'Testhaus',
  standbyMessage: 'Test-Standby',
  home: null,
} satisfies ResolvedPropertyConfig;

const property = signal<ResolvedPropertyConfig>(TEST_PROPERTY);

class MockPropertyContentService {
  readonly property = property.asReadonly();
  moduleContent(id: string) {
    return property().menuItems.find((entry) => entry.id === id)?.module ?? null;
  }
}

/** Records who is being polled: `open` counts up, `close` marks it ended. */
class MockLiveService {
  readonly epoch = signal(0);
  held = LIVE_WAITING as LiveState;
  readonly sessions: {
    key: string;
    closed: boolean;
    state: WritableSignal<LiveState>;
    query: LiveQuery;
  }[] = [];
  open(key: string, _source: unknown, _content: string, query: LiveQuery) {
    const session = { key, closed: false, state: signal(this.held), query };
    this.sessions.push(session);
    return {
      state: session.state.asReadonly(),
      narrow: (next: LiveQuery) => (session.query = next),
      close: () => (session.closed = true),
    };
  }
}

function segmentsOf(path: string): UrlSegment[] {
  return path
    .split('/')
    .filter((part) => part !== '')
    .map((part) => new UrlSegment(part, {}));
}

const ANSWERED: LiveState = { data: 'bald', receivedAt: 1, failed: false };

/** `held` is what the service still has when a live section opens. */
/** How many sections hold back the return to Home. */
let holds = 0;
const hold = () => {
  holds += 1;
  return () => (holds -= 1);
};

function renderAtUrl(path: string, held: LiveState = LIVE_WAITING, params?: unknown) {
  const url = new BehaviorSubject<UrlSegment[]>(segmentsOf(path));

  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      { provide: PropertyContentService, useClass: MockPropertyContentService },
      {
        provide: GUEST_MODULES,
        useValue: [
          NOTE_MODULE,
          LIVE_MODULE,
          { ...LIVE_MODULE, key: 'wetter', staysOpen: true },
          JUMP_MODULE,
        ],
      },
      { provide: GuestLiveService, useClass: MockLiveService },
      { provide: HomeReturnService, useValue: { hold } },
      {
        provide: PREFERENCE_GATEWAY,
        useValue: {
          load: () => Promise.resolve(null),
          save: () => Promise.resolve(),
          clear: () => Promise.resolve(),
        },
      },
      { provide: ActivatedRoute, useValue: { url } },
    ],
  });

  if (params !== undefined) {
    vi.spyOn(TestBed.inject(Router), 'currentNavigation').mockReturnValue({
      extras: jumpWith({ params, from: null, epoch: 0 }),
    } as Navigation);
  }
  (TestBed.inject(GuestLiveService) as unknown as MockLiveService).held = held;
  const fixture = TestBed.createComponent(SectionHostComponent);
  fixture.detectChanges();
  const element = fixture.nativeElement as HTMLElement;
  const live = TestBed.inject(GuestLiveService) as unknown as MockLiveService;
  return { fixture, element, url, live, text: () => element.textContent ?? '' };
}

describe('SectionHostComponent', () => {
  beforeEach(() => {
    TestBed.resetTestingModule();
    property.set(TEST_PROPERTY);
    holds = 0;
  });

  const withLive = (note = 'Haltestelle') => ({
    ...TEST_PROPERTY,
    menuItems: [
      item('home', '', null),
      item('info', '/info', { note: 'Meeresrauschen-77' }),
      item('surroundings', '/surroundings', { note }),
    ],
  });

  describe('opened by a jump', () => {
    beforeEach(() =>
      property.set({ ...TEST_PROPERTY, menuItems: [item('karte', '/karte', { any: 1 })] }),
    );

    it.each([
      ['what it brought', { place: 'See' }, 'opened with See'],
      ['nothing the module can use', { place: '' }, 'opened with nothing'],
      ['something else altogether', 42, 'opened with nothing'],
      ['nothing', undefined, 'opened with nothing'],
    ])('gives the module %s', (_, params, text) => {
      expect(renderAtUrl('/karte', LIVE_WAITING, params).text()).toContain(text);
    });

    it('starts as usual for the next guest', async () => {
      const { fixture, live, text } = renderAtUrl('/karte', LIVE_WAITING, { place: 'See' });
      live.epoch.set(1);
      await fixture.whenStable();
      expect(text()).toContain('opened with nothing');
    });
  });

  it('passes a module’s query on until the section is left', async () => {
    property.set(withLive());
    const { fixture, url, live } = renderAtUrl('/surroundings', ANSWERED);
    const narrow = fixture.debugElement
      .query(By.directive(LiveModuleComponent))
      .componentInstance.narrow() as LiveNarrow;

    narrow({ to: 'hbf' });
    await fixture.whenStable();
    expect(live.sessions[0]!.query).toEqual({ to: 'hbf' });

    // new content opens a new session, for the same choice
    property.set(withLive('Bahnhof'));
    await fixture.whenStable();
    expect(live.sessions[1]!.query).toEqual({ to: 'hbf' });

    url.next(segmentsOf('/info'));
    await fixture.whenStable();
    url.next(segmentsOf('/surroundings'));
    await fixture.whenStable();
    expect(live.sessions.at(-1)!.query).toEqual({});
  });

  it('gives the next guest a view of its own, without the choice of the one before', async () => {
    property.set(withLive());
    const { fixture, live } = renderAtUrl('/surroundings', ANSWERED);
    const view = () => fixture.debugElement.query(By.directive(LiveModuleComponent));
    const before = view().componentInstance as LiveModuleComponent;
    before.narrow()({ to: 'hbf' });
    await fixture.whenStable();

    live.epoch.set(1);
    await fixture.whenStable();

    expect(view().componentInstance).not.toBe(before);
    expect(live.sessions.at(-1)!.query).toEqual({});
  });

  it('polls a live module only while its screen is shown', async () => {
    property.set(withLive());
    const { fixture, url, live, text } = renderAtUrl('/info');
    expect(live.sessions).toHaveLength(0);

    url.next(segmentsOf('/surroundings'));
    await fixture.whenStable();
    expect(live.sessions.map((session) => session.key)).toEqual(['surroundings']);
    expect(text()).toContain('Wird geladen …');

    live.sessions[0]!.state.set({ data: 'bald', receivedAt: 1, failed: false });
    await fixture.whenStable();
    expect(text()).toContain('Haltestelle: bald');

    /* A content poll replaces every object but not the module: no restart. */
    property.set(withLive());
    await fixture.whenStable();
    expect(live.sessions).toHaveLength(1);
    expect(live.sessions[0]!.closed).toBe(false);

    url.next(segmentsOf('/info'));
    await fixture.whenStable();
    expect(live.sessions[0]!.closed).toBe(true);
    expect(text()).toContain('Meeresrauschen-77');
  });

  it('shows what is held at once', () => {
    property.set(withLive());

    expect(renderAtUrl('/surroundings', ANSWERED).text()).toContain('Haltestelle: bald');
  });

  it('starts another module with its own loading, whatever the last one had', async () => {
    property.set({
      ...withLive(),
      menuItems: [...withLive().menuItems, item('wetter', '/wetter', { note: 'Wetter' })],
    });
    const { fixture, url, live, text } = renderAtUrl('/surroundings', ANSWERED);

    live.held = LIVE_WAITING;
    url.next(segmentsOf('/wetter'));
    await fixture.whenStable();

    expect(text()).toContain('wetter-Label');
    expect(text()).toContain('Wird geladen …');
  });

  it('holds back the return to Home only while a module that stays open is shown', async () => {
    property.set({
      ...withLive(),
      menuItems: [...withLive().menuItems, item('wetter', '/wetter', { note: 'Wetter' })],
    });
    const { fixture, url } = renderAtUrl('/surroundings', ANSWERED);
    expect(holds).toBe(0);

    url.next(segmentsOf('/wetter'));
    await fixture.whenStable();
    expect(holds).toBe(1);

    url.next(segmentsOf('/surroundings'));
    await fixture.whenStable();
    expect(holds).toBe(0);

    url.next(segmentsOf('/wetter'));
    await fixture.whenStable();
    fixture.destroy();
    expect(holds).toBe(0);
  });

  it('starts afresh when the module content changes, without leaving the screen', async () => {
    property.set(withLive());
    const { fixture, live, text } = renderAtUrl('/surroundings', ANSWERED);
    await fixture.whenStable();
    live.held = LIVE_WAITING;

    property.set(withLive('Bahnhof'));
    await fixture.whenStable();

    expect(live.sessions).toHaveLength(2);
    expect(live.sessions[0]!.closed).toBe(true);
    expect(live.sessions[1]!.closed).toBe(false);
    expect(text()).toContain('Bahnhof: waiting');
  });

  it('stops polling when the screen is left or the section loses its content', async () => {
    property.set(withLive());
    const left = renderAtUrl('/surroundings');
    await left.fixture.whenStable();
    property.set(TEST_PROPERTY);
    await left.fixture.whenStable();
    expect(left.live.sessions[0]!.closed).toBe(true);

    property.set(withLive());
    await left.fixture.whenStable();
    left.fixture.destroy();
    expect(left.live.sessions[1]!.closed).toBe(true);
  });

  it('renders the section title and the module screen with its content', () => {
    const { element, text } = renderAtUrl('/info');

    expect(element.querySelector('h1')?.textContent).toContain('info-Label');
    expect(element.querySelector('app-note-module')).not.toBeNull();
    expect(text()).toContain('Meeresrauschen-77');
    /* The module arm never renders the placeholder. */
    expect(text()).not.toContain('Bald verfügbar.');
  });

  it('renders the placeholder for a claimed route with nothing to show', () => {
    const { element, text } = renderAtUrl('/surroundings');

    expect(element.querySelector('app-note-module')).toBeNull();
    /* The sidebar entry is untouched — the section still has its own label. */
    expect(text()).toContain('surroundings-Label');
    expect(text()).toContain('Bald verfügbar.');
  });

  it('renders the unavailable state for a route the delivered menu does not claim', () => {
    const { text } = renderAtUrl('/nicht-freigeschaltet');

    expect(text()).toContain('Dieser Bereich ist nicht verfügbar');
    expect(text()).not.toContain('Bald verfügbar.');
  });

  it('re-resolves when only :sectionKey changes, without a new instance', () => {
    const { fixture, element, url } = renderAtUrl('/info');
    expect(element.querySelector('app-note-module')).not.toBeNull();

    url.next(segmentsOf('/surroundings'));
    fixture.detectChanges();

    expect(element.querySelector('app-note-module')).toBeNull();
    expect(element.textContent).toContain('Bald verfügbar.');
  });
});
