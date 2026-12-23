import { Component, input, provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideIcons } from '@ng-icons/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { REGISTERED_ICONS } from '../../core/icons/registered-icons';
import { LOADING_DELAY_MS, LOADING_MIN_MS } from '../../core/modules/loading-spinner.component';
import {
  LIVE_WAITING,
  type LiveNarrow,
  type LiveSource,
  type LiveState,
  type ModuleDefinition,
} from '../../core/modules/module-api';
import { PREFERENCE_GATEWAY } from '../../core/preferences/preference-gateway';
import { ModuleViewComponent } from './module-view.component';

@Component({ template: 'screen: {{ content().note }} {{ live().data?.value ?? "nothing" }}' })
class ScreenComponent {
  readonly content = input.required<{ note: string }>();
  readonly live = input.required<LiveState<{ value: string }>>();
  readonly narrow = input.required<LiveNarrow>();
}

@Component({ template: 'screen: {{ content().note }}' })
class PlainComponent {
  readonly content = input.required<{ note: string }>();
}

/** `value` is empty while the server is still getting it. */
const SOURCE: LiveSource = {
  parse: (data) => data,
  pending: (data) => (data as { value: string }).value === '',
};

const answer = (value: string, rest: Partial<LiveState> = {}): LiveState => ({
  data: { value },
  receivedAt: 1,
  failed: false,
  ...rest,
});
const FAILED: LiveState = { data: null, receivedAt: null, failed: true };
const LOADING = 'Wird geladen …';
const UNAVAILABLE = 'Gerade nicht verfügbar';

describe('ModuleViewComponent', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    TestBed.resetTestingModule();
  });

  afterEach(() => vi.useRealTimers());

  function render(live: LiveState, source: LiveSource = SOURCE) {
    return renderModule({ component: ScreenComponent, live: source }, live);
  }

  function renderModule(definition: Pick<ModuleDefinition, 'component' | 'live'>, live: LiveState) {
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideIcons(REGISTERED_ICONS),
        {
          provide: PREFERENCE_GATEWAY,
          useValue: {
            load: () => Promise.resolve(null),
            save: () => Promise.resolve(),
            clear: () => Promise.resolve(),
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(ModuleViewComponent);
    fixture.componentRef.setInput('definition', definition);
    fixture.componentRef.setInput('content', { note: 'a' });
    fixture.componentRef.setInput('live', live);
    fixture.detectChanges();
    return {
      fixture,
      text: () => (fixture.nativeElement as HTMLElement).textContent!.trim(),
      update(next: LiveState) {
        fixture.componentRef.setInput('live', next);
        fixture.detectChanges();
      },
      pass(ms: number) {
        vi.advanceTimersByTime(ms);
        fixture.detectChanges();
      },
    };
  }

  it('shows a module without live data at once', () => {
    expect(renderModule({ component: PlainComponent }, LIVE_WAITING).text()).toBe('screen: a');
  });

  it('shows a fast answer at once', () => {
    const view = render(LIVE_WAITING);
    expect(view.text()).toBe(LOADING);

    view.pass(LOADING_DELAY_MS - 1);
    view.update(answer('one'));

    expect(view.text()).toBe('screen: a one');
  });

  it('holds a slow answer back until the spinner has had its time', () => {
    const view = render(LIVE_WAITING);
    view.pass(LOADING_DELAY_MS + 1);

    view.update(answer('one'));
    expect(view.text()).toBe(LOADING);

    view.pass(LOADING_MIN_MS);
    expect(view.text()).toBe('screen: a one');
  });

  it('loads for as long as the server is getting the data', () => {
    const view = render(LIVE_WAITING);
    view.update(answer('', { pending: true }));
    view.pass(600_000);
    expect(view.text()).toBe(LOADING);

    view.update(answer('one'));
    expect(view.text()).toBe('screen: a one');
  });

  it.each([
    ['the request failed', FAILED],
    ['there is nothing to show', { data: null, receivedAt: 1, failed: false }],
    ['asking failed while the server was getting the data', answer('', { failed: true })],
  ])('says "not available" when %s, and recovers by itself', (_, live) => {
    const view = render(live);
    expect(view.text()).toContain(UNAVAILABLE);

    view.update(answer('one'));
    expect(view.text()).toBe('screen: a one');
  });

  it.each([
    ['a failure', answer('one', { failed: true }), 'one'],
    ['a new start', LIVE_WAITING, 'nothing'],
    ['the server getting data again', answer('', { pending: true }), ''],
    ['data that is gone', { data: null, receivedAt: 2, failed: false }, 'nothing'],
  ])('never takes a screen away that was ready, after %s', (_, live, value) => {
    const view = render(answer('one'));
    const screen = view.fixture.nativeElement.querySelector('ng-component');

    view.update(live);
    view.pass(60_000);

    expect(view.text()).toBe(`screen: a ${value}`.trim());
    expect(view.fixture.nativeElement.querySelector('ng-component')).toBe(screen);
  });

  it('lets the module say when part of the data is enough, or not', () => {
    const ready = (data: unknown) => (data as { value: string }).value !== 'useless';
    const partly = render(answer('', { pending: true }), { ...SOURCE, ready });
    expect(partly.text()).toBe('screen: a');

    TestBed.resetTestingModule();
    expect(render(answer('useless'), { ...SOURCE, ready }).text()).toContain(UNAVAILABLE);
  });
});
