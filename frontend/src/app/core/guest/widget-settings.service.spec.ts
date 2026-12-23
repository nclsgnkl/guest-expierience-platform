import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DeviceTokenStore } from '../api/device-token.store';
import { provideGuestApi } from '../api/provide-guest-api';
import { FETCH_TIMEOUT_MS, GuestDataService } from './guest-data.service';
import { WidgetSettingsService } from './widget-settings.service';

const URL = '/api/guest/widgets/transit/departures/settings';

describe('WidgetSettingsService', () => {
  const refresh = vi.fn(async () => undefined);
  const refreshAnew = vi.fn(async () => undefined);
  const payload = vi.fn();
  const handleUnauthorized = vi.fn();
  let service: WidgetSettingsService;
  let http: HttpTestingController;

  beforeEach(() => {
    vi.useFakeTimers();
    refresh.mockClear();
    refreshAnew.mockClear();
    payload.mockReturnValue({ occupancy: 'OCCUPIED', stayKey: 'stay-anna' });
    handleUnauthorized.mockClear();
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideGuestApi(),
        provideHttpClientTesting(),
        {
          provide: GuestDataService,
          useValue: { refresh, refreshAnew, payload, handleUnauthorized },
        },
      ],
    });
    TestBed.inject(DeviceTokenStore).set('token');
    service = TestBed.inject(WidgetSettingsService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    TestBed.inject(DeviceTokenStore).clear();
    vi.useRealTimers();
  });

  const load = () => service.load('transit', 'departures');
  const save = () => service.save('transit', 'departures', { stop: ['a'], lines: [] });

  it('reads the fields, also with what the wire leaves out or sends as null', async () => {
    const loading = load();
    const label = { de: 'x', en: 'x' };
    http.expectOne(URL).flush({
      fields: [
        { name: 'stop', kind: 'single', label, hint: null, choices: [{ value: 'a', label }] },
        {
          name: 'lines',
          kind: 'multiple',
          label,
          hint: label,
          dependsOn: 'stop',
          choices: [{ value: '7', label, availableFor: ['a'] }],
        },
      ],
      values: { stop: ['a'], lines: [] },
    });

    expect(await loading).toEqual({
      fields: [
        {
          name: 'stop',
          kind: 'single',
          label,
          hint: null,
          dependsOn: null,
          choices: [{ value: 'a', label, availableFor: [] }],
        },
        {
          name: 'lines',
          kind: 'multiple',
          label,
          hint: label,
          dependsOn: 'stop',
          choices: [{ value: '7', label, availableFor: ['a'] }],
        },
      ],
      values: { stop: ['a'], lines: [] },
    });
  });

  const label = { de: 'x' };
  const field = { name: 'stop', kind: 'single', label, choices: [{ value: 'a', label }] };
  const answer = (change: object, values: unknown = { stop: ['a'] }) => ({
    fields: [{ ...field, ...change }],
    values,
  });

  it.each([
    ['something else', { nothing: 1 }],
    ['nothing', null],
    ['no list of fields', { fields: {}, values: {} }],
    ['a field that is null', { fields: [null], values: {} }],
    ['a field without a name', answer({ name: undefined })],
    ['an unknown kind', answer({ kind: 'slider' })],
    ['a field without a label', answer({ label: null })],
    ['a label that is no text', answer({ label: { de: 7 } })],
    ['a hint that is no text', answer({ hint: 'x' })],
    ['choices that are no list', answer({ choices: 'a' })],
    ['a choice that is null', answer({ choices: [null] })],
    ['a choice without a label', answer({ choices: [{ value: 'a' }] })],
    ['a choice for no list', answer({ choices: [{ value: 'a', label, availableFor: 'b' }] })],
    ['no values', answer({}, null)],
    ['a value that is no list', answer({}, { stop: 'a' })],
    ['a list with something else', answer({}, { stop: [1] })],
  ])('has none from an answer with %s', async (_, malformed) => {
    const loading = load();
    http.expectOne(URL).flush(malformed);
    expect(await loading).toBeNull();
  });

  it('reads the least a field needs', async () => {
    const loading = load();
    http.expectOne(URL).flush(answer({}));
    expect(await loading).not.toBeNull();
  });

  it('replaces the values of all fields', async () => {
    const saving = save();
    const request = http.expectOne({ url: URL, method: 'PUT' });
    expect(request.request.body).toEqual({
      stayKey: 'stay-anna',
      values: { stop: ['a'], lines: [] },
    });
    request.flush(null, { status: 204, statusText: 'x' });
    expect(await saving).toBe(true);
  });

  it('sends nothing without a stay', async () => {
    payload.mockReturnValue({ occupancy: 'VACANT' });
    expect(await save()).toBe(false);
    http.expectNone(URL);
  });

  it('fails on 409 and fetches the content anew: one under way may be of the guest before', async () => {
    const saving = save();
    http.expectOne(URL).flush({ code: 'stay-changed' }, { status: 409, statusText: 'x' });
    expect(await saving).toBe(false);
    expect(refreshAnew).toHaveBeenCalledOnce();
  });

  it.each([400, 404, 503])(
    'fails on %s and looks what has become of the content',
    async (status) => {
      const saving = save();
      http.expectOne(URL).flush({}, { status, statusText: 'x' });
      expect(await saving).toBe(false);
      expect(refresh).toHaveBeenCalledOnce();
    },
  );

  it('gives up after 4 seconds, loading and saving', async () => {
    const both = Promise.all([load(), save()]);
    await vi.advanceTimersByTimeAsync(FETCH_TIMEOUT_MS);
    expect(await both).toEqual([null, false]);
  });

  it('unpairs on 401', async () => {
    const loading = load();
    http.expectOne(URL).flush({}, { status: 401, statusText: 'x' });
    expect(await loading).toBeNull();
    expect(handleUnauthorized).toHaveBeenCalledOnce();
  });
});
