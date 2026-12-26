import { TestBed } from '@angular/core/testing';
import { StayDto } from '@gxp/api-client';
import { RouterTestingHarness } from '@angular/router/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TextService } from '../core/i18n/text.service';
import { Box, provideApp } from '../testing/box';

/** 25 December, 11:30 in Berlin. */
const NOW = '2026-12-25T10:30:00Z';
const ROOMS = [
  { id: 1, code: '1', displayName: 'Dachstudio' },
  { id: 2, code: '2', displayName: 'Scheune' },
];

describe('StaysComponent', () => {
  let harness: RouterTestingHarness;
  let page: HTMLElement;
  let box: Box;

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(NOW) });
    TestBed.configureTestingModule({ providers: provideApp() });
    TestBed.inject(TextService).choose('de');
    box = new Box();
    await box.loginAs('lisa');
    harness = await RouterTestingHarness.create();
  });

  afterEach(() => vi.useRealTimers());

  async function show(stays: Partial<StayDto>[]): Promise<void> {
    await harness.navigateByUrl('/stays');
    page = harness.routeNativeElement!;
    await box.answerHouse(ROOMS);
    box.answer(
      await box.request('GET', '/api/manager/stays'),
      stays.map((stay, index) => ({ id: index + 1, roomId: 1, status: 'BOOKED', ...stay })),
    );
    await box.settled(harness.fixture);
  }

  function texts(selector: string): string[] {
    return [...page.querySelectorAll(selector)].map((element) =>
      element.textContent!.replace(/\s+/g, ' ').trim(),
    );
  }

  async function press(name: string): Promise<void> {
    [...page.querySelectorAll('button')]
      .find((button) => (button.getAttribute('aria-label') ?? button.textContent!).includes(name))!
      .click();
    await box.settled(harness.fixture);
  }

  const jonas = {
    displayName: 'Jonas Weber',
    checkIn: '2026-12-23T14:00:00Z',
    checkOut: '2026-12-25T11:00:00Z',
  };
  const yilmaz = {
    displayName: 'Familie Yilmaz',
    roomId: 2,
    checkIn: '2026-12-27T14:00:00Z',
    checkOut: '2027-01-03T10:00:00Z',
  };
  const berger = {
    displayName: 'Familie Berger',
    checkIn: '2026-12-10T14:00:00Z',
    checkOut: '2026-12-12T10:00:00Z',
  };

  it('lists who is here and who will come, and the past only on request', async () => {
    await show([yilmaz, berger, jonas]);

    expect(texts('.stay td')).toEqual([
      ...['Jonas Weber', 'Dachstudio', 'Mi, 23.12., 15:00', 'Fr, 25.12., 12:00', 'Reist heute ab'],
      ...['Familie Yilmaz', 'Scheune', 'So, 27.12., 15:00', 'So, 03.01., 11:00', 'Geplant'],
    ]);
    expect(page.querySelector('.stay a')?.getAttribute('href')).toBe('/stays/3');

    await press('Vergangene anzeigen (1)');
    expect(texts('.stay__guest')).toEqual(['Jonas Weber', 'Familie Yilmaz', 'Familie Berger']);
  });

  it('shows two weeks or a month and goes on from there', async () => {
    await show([yilmaz, berger, jonas]);
    const period = () => texts('.plan__period')[0];
    const bars = () => texts('.bar');

    expect(period()).toBe('21. Dezember bis 3. Januar');
    expect(bars()).toEqual(['Jonas Weber', 'Familie Yilmaz']);
    expect(page.querySelector('.bar')?.getAttribute('aria-label')).toBe(
      'Jonas Weber, Mi, 23.12., 15:00 – Fr, 25.12., 12:00',
    );
    expect(texts('.day--today')).toEqual(['Fr25']);

    await press('Früher');
    expect(period()).toBe('7. Dezember bis 20. Dezember');
    expect(bars()).toEqual(['Familie Berger']);

    await press('Monat');
    expect(period()).toBe('Dezember 2026');
    expect(bars()).toEqual(['Familie Berger', 'Jonas Weber', 'Familie Yilmaz']);

    await press('Später');
    expect(period()).toBe('Januar 2027');
    expect(bars()).toEqual(['Familie Yilmaz']);

    await press('2 Wochen');
    expect(period()).toBe('28. Dezember bis 10. Januar');
    await press('Heute');
    expect(period()).toBe('21. Dezember bis 3. Januar');
  });

  it('says when there is nothing', async () => {
    await show([]);

    expect(texts('.hint')).toEqual(['Zurzeit ist niemand da und kein Aufenthalt geplant.']);
    expect(texts('.room__name')).toEqual(['Dachstudio', 'Scheune']);
  });
});
