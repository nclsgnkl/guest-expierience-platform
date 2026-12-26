import { TestBed } from '@angular/core/testing';
import { RouterTestingHarness } from '@angular/router/testing';
import type { AuditEntryDto } from '@gxp/api-client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TextService } from '../core/i18n/text.service';
import { Box, PROPERTY, provideApp } from '../testing/box';

const LOG = '/api/manager/audit';

function entry(id: number, occurredAt: string, of: Partial<AuditEntryDto> = {}): AuditEntryDto {
  return {
    id,
    occurredAt,
    actor: 'lisa',
    address: '192.168.1.20',
    viaProxy: false,
    action: 'update',
    entity: 'room',
    entityId: '1',
    fields: ['displayName'],
    ...of,
  };
}

describe('LogComponent', () => {
  let harness: RouterTestingHarness;
  let page: HTMLElement;
  let box: Box;

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-25T10:30:00Z') });
    TestBed.configureTestingModule({ providers: provideApp() });
    TestBed.inject(TextService).choose('de');
    box = new Box();
    await box.loginAs('lisa');
    harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/log');
    page = harness.routeNativeElement!;
  });

  afterEach(() => vi.useRealTimers());

  async function answer(
    index: number,
    entries: AuditEntryDto[],
    total = entries.length,
    zone = 'Europe/Berlin',
  ): Promise<void> {
    const request = await box.request('GET', LOG);
    expect(request.request.params.get('page')).toBe(String(index));
    box.answer(request, { entries, page: index, size: 50, total });
    await box.answerHouse([{ id: 1, code: '1', displayName: 'Dachstudio' }], {
      ...PROPERTY,
      timezone: zone,
    });
    for (const list of ['stays', 'devices', 'assets']) {
      box.answer(await box.request('GET', `/api/manager/${list}`), []);
    }
    await box.settled(harness.fixture);
  }

  function texts(selector: string): string[] {
    return [...page.querySelectorAll(selector)].map((element) =>
      element.textContent!.replace(/\s+/g, ' ').trim(),
    );
  }

  function button(name: string): HTMLButtonElement {
    return [...page.querySelectorAll('button')].find(
      ({ textContent }) => textContent!.trim() === name,
    )!;
  }

  it('shows the entries by day, at the time of the property', async () => {
    const entries = [
      entry(9, '2026-12-25T00:10:00Z'),
      entry(8, '2026-12-24T23:30:00Z', {
        action: 'login-success',
        entity: 'user',
        entityId: 'lisa',
        fields: [],
      }),
      entry(7, '2026-12-24T22:30:00Z', { entityId: '2' }),
    ];
    await answer(0, entries);

    expect(texts('h2')).toEqual(['Freitag, 25. Dezember 2026', 'Donnerstag, 24. Dezember 2026']);
    expect(texts('.line > *')).toEqual([
      ...['01:10', 'Zimmer geändert: DachstudioName', 'lisa'],
      ...['00:30', 'AngemeldetAdresse 192.168.1.20', 'lisa'],
      ...['23:30', 'Zimmer geändert (inzwischen gelöscht)Name', 'lisa'],
    ]);
    expect(texts('.pages__range')).toEqual(['Einträge 1 bis 3 von 3']);
    expect(button('Neuere').disabled && button('Ältere').disabled).toBe(true);
  });

  it('turns the pages and begins each at its top', async () => {
    const full = Array.from({ length: 50 }, (_, i) => entry(99 - i, '2026-12-25T10:00:00Z'));
    await answer(0, full, 52);

    button('Ältere').click();
    const last = [entry(2, '2026-12-01T10:00:00Z'), entry(1, '2026-12-01T09:00:00Z')];
    await answer(1, last, 52);

    expect(texts('.pages__range')).toEqual(['Einträge 51 bis 52 von 52']);
    expect(texts('h2')).toEqual(['Dienstag, 1. Dezember 2026']);
    expect(document.activeElement).toBe(page.querySelector('h1'));
    expect(button('Ältere').disabled).toBe(true);

    button('Neuere').click();
    await answer(0, full, 52);
    expect(texts('.pages__range')).toEqual(['Einträge 1 bis 50 von 52']);
  });

  it('keeps the page and offers another try when the next one does not come', async () => {
    const full = Array.from({ length: 50 }, (_, i) => entry(99 - i, '2026-12-25T10:00:00Z'));
    await answer(0, full, 51);

    button('Ältere').click();
    box.refuse(await box.request('GET', LOG), 500);
    await box.settled(harness.fixture);

    expect(texts('[role=alert]')).toHaveLength(1);
    expect(texts('.pages__range')).toEqual(['Einträge 1 bis 50 von 51']);

    button('Noch einmal versuchen').click();
    await answer(1, [entry(1, '2026-12-01T09:00:00Z')], 51);
    expect(texts('[role=alert]')).toEqual([]);
    expect(texts('.pages__range')).toEqual(['Einträge 51 bis 51 von 51']);
  });
});
