import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { provideIcons } from '@ng-icons/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { PropertyContentService } from '../core/content/property-content.service';
import { GuestLiveService } from '../core/guest/guest-live.service';
import { ModuleDataStore } from '../core/guest/module-data.store';
import { HomeReturnService } from '../core/home-return/home-return.service';
import { REGISTERED_ICONS } from '../core/icons/registered-icons';
import { GUEST_MODULES } from '../core/modules/module-api';
import { PREFERENCE_GATEWAY } from '../core/preferences/preference-gateway';
import { SectionHostComponent } from '../features/section-host/section-host.component';
import { INFO_MODULE } from './info/info.definition';

/** From a topic to another section and back, over the browser's real history. */
const german = <T>(text: Record<string, T>) => text['de']!;
const topic = (id: string, title: string, links: string[]) => ({
  id,
  title: { de: title },
  lede: { de: 'Text' },
  rows: [],
  links,
});
const INFO = {
  topics: [topic('out', 'Check-out', []), topic('net', 'Internet', ['wlan', 'weather'])],
};

describe('jumps out of a topic', () => {
  const item = (id: string, module: object | null) => ({
    id,
    label: `${id} im Menü`,
    icon: 'phosphorWifiHigh',
    route: `/${id}`,
    module,
  });
  const active = signal<string[]>([]);
  let harness: RouterTestingHarness;
  let router: Router;

  beforeEach(async () => {
    active.set(['info', 'wlan']);
    const info = INFO_MODULE.resolve(INFO_MODULE.parse(INFO, 'de')!, german);
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideIcons(REGISTERED_ICONS),
        provideRouter([{ path: ':sectionKey', component: SectionHostComponent }]),
        { provide: GUEST_MODULES, useValue: [INFO_MODULE] },
        {
          provide: PropertyContentService,
          useValue: {
            property: () => ({
              menuItems: active().map((id) => item(id, id === 'info' ? info : null)),
              settings: item('settings', null),
            }),
            moduleContent: () => ({}),
          },
        },
        { provide: ModuleDataStore, useValue: { epoch: signal(1) } },
        { provide: GuestLiveService, useValue: { epoch: signal(1) } },
        { provide: HomeReturnService, useValue: {} },
        { provide: PREFERENCE_GATEWAY, useValue: { load: () => Promise.resolve(null) } },
      ],
    });
    harness = await RouterTestingHarness.create('/info');
    router = TestBed.inject(Router);
    router.setUpLocationChangeListener();
  });

  const root = () => harness.fixture.nativeElement as HTMLElement;
  const button = (label: string) =>
    [...root().querySelectorAll('button')].find((it) => it.textContent!.trim() === label);

  async function tap(label: string, url = router.url) {
    button(label)!.click();
    await vi.waitFor(() => expect(router.url).toBe(url));
    await harness.fixture.whenStable();
  }

  it('offers only the sections the room has, by their names in the menu', async () => {
    await tap('Internet');

    expect(button('wlan im Menü')).toBeDefined();
    expect(button('weather im Menü')).toBeUndefined();

    active.set(['info', 'weather']);
    await harness.fixture.whenStable();
    expect(button('wlan im Menü')).toBeUndefined();
    expect(button('weather im Menü')).toBeDefined();
  });

  it('opens the same topic again on the way back', async () => {
    await tap('Internet');
    await tap('wlan im Menü', '/wlan');

    await tap('Zurück', '/info');

    expect(root().querySelector('h2')!.textContent!.trim()).toBe('Internet');
    expect(button('Zurück')).toBeUndefined();

    // opened from the menu, it starts with the first topic as usual
    await harness.navigateByUrl('/wlan');
    await harness.navigateByUrl('/info');
    expect(root().querySelector('h2')!.textContent!.trim()).toBe('Check-out');
  });
});
