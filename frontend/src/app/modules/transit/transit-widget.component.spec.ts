import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { LOADING_DELAY_MS, LOADING_MIN_MS } from '../../core/modules/loading-spinner.component';
import { LIVE_WAITING, type LiveState } from '../../core/modules/module-api';
import { TRANSIT_WIDGET_LIVE } from './transit-widget';
import { TransitWidgetComponent } from './transit-widget.component';
import { TRANSIT_MODULE } from './transit.definition';

const NOW = Date.parse('2026-12-23T16:42:00Z');
/** 1 h ahead of the server: only the server's clock counts. */
const DEVICE_NOW = NOW + 60 * 60_000;

const at = (minutes: number) => new Date(NOW + minutes * 60_000).toISOString();
const departure = (minutes: number, line = '19') => ({
  line,
  destination: `Ziel ${line}`,
  scheduled: at(minutes),
});
const ANSWER = {
  serverTime: at(0),
  loading: false,
  stop: 'Ortsmitte',
  stopKey: 'a',
  timeZone: 'Europe/Berlin',
  departures: [departure(5), departure(10, '7'), departure(16, '16')],
};
const EMPTY = 'Keine Abfahrten für diese Auswahl.';
const UNAVAILABLE = 'Gerade nicht verfügbar';

describe('TRANSIT_WIDGET_LIVE', () => {
  const { parse, pending, ready } = TRANSIT_WIDGET_LIVE;

  it('tells departures, none, loading and no data apart', () => {
    const state = (rest: object) => {
      const board = parse({ ...ANSWER, ...rest })!;
      return { ready: ready!(board), pending: pending!(board) };
    };

    expect(state({})).toEqual({ ready: true, pending: false });
    expect(state({ departures: [] })).toEqual({ ready: true, pending: false });
    expect(state({ departures: null, loading: true })).toEqual({ ready: false, pending: true });
    expect(state({ departures: null })).toEqual({ ready: false, pending: false });
    expect(state({ departures: undefined })).toEqual({ ready: false, pending: false });
  });

  it.each([
    ['nothing', null],
    ['no time', { ...ANSWER, serverTime: 'soon' }],
    ['no stop', { ...ANSWER, stop: undefined }],
    ['no key of the stop', { ...ANSWER, stopKey: undefined }],
    ['something else for departures', { ...ANSWER, departures: 'none' }],
    ['a broken departure', { ...ANSWER, departures: [departure(5), { line: '7' }] }],
  ])('takes no answer with %s', (_, answer) => {
    expect(parse(answer)).toBeNull();
  });

  it('lives with an unknown time zone', () => {
    expect(parse({ ...ANSWER, timeZone: 'Mars/Base' })?.timeZone).toBeNull();
  });
});

describe('TransitWidgetComponent', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(DEVICE_NOW);
    TestBed.resetTestingModule();
  });

  afterEach(() => vi.useRealTimers());

  const live = (rest: object = {}, state: Partial<LiveState> = {}): LiveState => ({
    data: TRANSIT_WIDGET_LIVE.parse({ ...ANSWER, ...rest }),
    receivedAt: DEVICE_NOW,
    failed: false,
    ...state,
  });

  function render(state: LiveState) {
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
    const fixture = TestBed.createComponent(TransitWidgetComponent);
    const content = {
      stops: [
        { key: 'a', name: 'Ortsmitte' },
        { key: 'b', name: 'Kirche' },
      ],
    };
    fixture.componentRef.setInput(
      'content',
      TRANSIT_MODULE.resolve(content, (text) => text['de']!),
    );
    const element = fixture.nativeElement as HTMLElement;
    const update = (next: LiveState) => {
      fixture.componentRef.setInput('live', next);
      fixture.detectChanges();
    };
    update(state);
    return {
      update,
      text: () => element.textContent!,
      rows: () => [...element.querySelectorAll('li')].map((row) => row.textContent!.trim()),
      waits: () => element.querySelector('app-loading-spinner') !== null,
      pass(ms: number) {
        vi.advanceTimersByTime(ms);
        fixture.detectChanges();
      },
    };
  }

  it('names the stop and lists line, time at the stop and destination, as planned', () => {
    const widget = render(live());

    expect(widget.text()).toContain('Ortsmitte');
    expect(widget.text()).toContain('Planzeit');
    expect(widget.rows()).toEqual(['1917:47Ziel 19', '717:52Ziel 7', '1617:58Ziel 16']);
  });

  it('says on which day it leaves when that is not today', () => {
    const widget = render(live({ departures: [departure(12 * 60), departure(48 * 60)] }));

    expect(widget.rows()).toEqual(['19morgen05:42Ziel 19', '19Freitag17:42Ziel 19']);
  });

  it('has its own words for no departure in the coming days', () => {
    expect(render(live({ departures: [] })).text()).toContain(EMPTY);
  });

  it('keeps the departures without the box until they have left, never saying there are none', () => {
    const widget = render(live({}, { offline: true }));

    widget.pass(6 * 60_000);
    expect(widget.rows()).toHaveLength(2);

    widget.pass(11 * 60_000);
    expect(widget.rows()).toEqual([]);
    expect(widget.text()).toContain(UNAVAILABLE);

    widget.update(live({ departures: [] }, { offline: true }));
    expect(widget.text()).toContain(UNAVAILABLE);
    expect(widget.text()).not.toContain(EMPTY);
  });

  it('waits in place for the next answer once those it had have left', () => {
    const widget = render(live({ departures: [departure(1)] }));

    widget.pass(2 * 60_000);

    expect(widget.waits()).toBe(true);
    expect(widget.text()).toContain('Ortsmitte');
  });

  it('loads in place after its stop was changed, holding the spinner for its time', () => {
    const widget = render(live());

    widget.update(LIVE_WAITING);
    expect(widget.waits()).toBe(true);
    expect(widget.text()).toContain('Ortsmitte');

    widget.update({ ...LIVE_WAITING, chosen: { stop: ['b'], lines: [] } });
    expect(widget.text()).toContain('Kirche');
    widget.update(LIVE_WAITING);
    expect(widget.text()).toContain('Kirche');
    widget.pass(LOADING_DELAY_MS + 1);

    widget.update(live({ stop: 'Kirche', stopKey: 'b' }));
    expect(widget.waits()).toBe(true);
    widget.pass(LOADING_MIN_MS);
    expect(widget.waits()).toBe(false);
    expect(widget.rows()).toHaveLength(3);
  });

  it('is not available when its stop has no data and none is coming', () => {
    const widget = render(live());

    widget.update(live({ departures: null }));
    expect(widget.text()).toContain(UNAVAILABLE);

    widget.update({ data: null, receivedAt: null, failed: true });
    expect(widget.text()).toContain(UNAVAILABLE);
  });
});
