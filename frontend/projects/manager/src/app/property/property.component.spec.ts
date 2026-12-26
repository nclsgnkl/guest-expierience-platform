import { TestBed } from '@angular/core/testing';
import { RouterTestingHarness } from '@angular/router/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { TextService } from '../core/i18n/text.service';
import { Box, PROPERTY, provideApp } from '../testing/box';

const URL = '/api/manager/property';

describe('PropertyComponent', () => {
  let harness: RouterTestingHarness;
  let page: HTMLElement;
  let box: Box;

  beforeEach(async () => {
    TestBed.configureTestingModule({ providers: provideApp() });
    TestBed.inject(TextService).choose('de');
    box = new Box();
    await box.loginAs('lisa');
    harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/property');
    page = harness.routeNativeElement!;
    box.answer(await box.request('GET', URL), PROPERTY, { ETag: '"v1"' });
    await settled();
  });

  const settled = () => box.settled(harness.fixture);
  const field = (name: string) => page.querySelector<HTMLInputElement>(`#property-${name}`)!;
  const state = () => page.querySelector('app-save-bar [role=status]')!.textContent!.trim();

  async function type(name: string, text: string): Promise<void> {
    field(name).value = text;
    field(name).dispatchEvent(new Event('input', { bubbles: true }));
    await settled();
  }

  async function press(text: string): Promise<void> {
    [...page.querySelectorAll('button')]
      .find((button) => button.textContent!.trim() === text)!
      .click();
    await settled();
  }

  it('saves the times together with everything else the property has', async () => {
    expect([field('arrival').value, field('departure').value]).toEqual(['15:00', '11:00']);

    await type('arrival', '16');
    expect(state()).toBe('Ungespeicherte Änderungen');
    await press('Speichern');

    const request = await box.request('PUT', URL);
    expect(request.request.headers.get('If-Match')).toBe('"v1"');
    expect(request.request.body).toEqual({ ...PROPERTY, defaultCheckInTime: '16:00' });
    box.answer(request, request.request.body, { ETag: '"v2"' });
    await settled();
    expect(state()).toBe('Gespeichert.');

    await type('departure', '10:00');
    await press('Speichern');
    const next = await box.request('PUT', URL);
    expect(next.request.headers.get('If-Match')).toBe('"v2"');
    expect(next.request.body.defaultCheckInTime).toBe('16:00');
  });

  it('names a time that does not exist, and takes the old one back', async () => {
    await type('departure', '25:00');
    await press('Speichern');

    expect(field('departure').getAttribute('aria-invalid')).toBe('true');
    expect(page.querySelector('#property-departure-note')?.textContent?.trim()).toBe(
      'Gib eine Uhrzeit ein, zum Beispiel 15:00.',
    );
    expect(document.activeElement).toBe(field('departure'));
    expect(box.open(URL)).toBe(0);

    await press('Verwerfen');
    expect(field('departure').value).toBe('11:00');
    expect(state()).toBe('');
  });

  it('overwrites nothing that somebody else saved, and loads that on request', async () => {
    await type('arrival', '16:00');
    await press('Speichern');
    box.refuse(await box.request('PUT', URL), 412, 'changed-meanwhile');
    await settled();

    expect(page.querySelector('[role=alert]')?.textContent).toContain('Jemand anderes');
    expect(field('arrival').value).toBe('16:00');

    await press('Neuen Stand laden');
    box.answer(await box.request('GET', URL), { ...PROPERTY, defaultCheckInTime: '14:00' });
    await settled();
    expect(field('arrival').value).toBe('14:00');
    expect(page.querySelector('[role=alert]')?.textContent?.trim()).toBe('');
  });
});
