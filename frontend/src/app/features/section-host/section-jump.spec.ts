import { Location } from '@angular/common';
import { Component, input, provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { provideIcons } from '@ng-icons/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { PropertyContentService } from '../../core/content/property-content.service';
import { GuestLiveService } from '../../core/guest/guest-live.service';
import { ModuleDataStore } from '../../core/guest/module-data.store';
import { HomeReturnService } from '../../core/home-return/home-return.service';
import { REGISTERED_ICONS } from '../../core/icons/registered-icons';
import { jumpWith } from '../../core/modules/jump';
import {
  GUEST_MODULES,
  LIVE_WAITING,
  type LiveState,
  type ModuleDefinition,
} from '../../core/modules/module-api';
import { ModuleLinkComponent } from '../../core/modules/module-link.component';
import { PREFERENCE_GATEWAY } from '../../core/preferences/preference-gateway';
import { SectionHostComponent } from './section-host.component';

/** Links between three modules, over the router and the browser's real history. */
declare module '../../core/modules/jump' {
  interface JumpParams {
    readonly tour: null;
    readonly map: { readonly place: string };
    readonly food: { readonly dish: string };
  }
}

@Component({ template: 'home' })
class HomeComponent {}

@Component({
  imports: [ModuleLinkComponent],
  template: `<p>tour</p>
    <app-module-link to="map" [params]="{ place: 'See' }" label="To the map" />
    <app-module-link to="map" [params]="{ place: '' }" label="To nowhere" />`,
})
class TourComponent {
  readonly content = input.required<object>();
}

@Component({
  imports: [ModuleLinkComponent],
  template: `<p>map of {{ params()?.place ?? 'everything' }}</p>
    <app-module-link to="food" label="To the food" />
    <app-module-link to="food" [here]="{ place: 'Bach' }" label="To the food at the Bach" />`,
})
class MapComponent {
  readonly content = input.required<object>();
  readonly live = input.required<LiveState>();
  readonly narrow = input<unknown>();
  readonly params = input<{ place: string } | null>(null);
}

@Component({
  imports: [ModuleLinkComponent],
  template: `<p>food</p>
    <app-module-link to="map" [params]="{ place: 'Tal' }" label="Show on the map" />`,
})
class FoodComponent {
  readonly content = input.required<object>();
}

const base = { parse: () => null, resolve: (content: object) => content };
const MODULES: ModuleDefinition[] = [
  { ...base, key: 'tour', component: TourComponent },
  {
    ...base,
    key: 'map',
    component: MapComponent,
    live: { parse: (data) => data },
    parseParams(params) {
      const { place } = params as { place: string };
      return place === '' ? null : { place };
    },
  },
  { ...base, key: 'food', component: FoodComponent },
];

const item = (id: string, module: object | null = {}) => ({
  id,
  label: `${id}-label`,
  icon: 'phosphorCircle',
  route: `/${id}`,
  module,
});
const menuItems = signal([item('tour')]);
const live = signal<LiveState>(LIVE_WAITING);
const epoch = signal(1);

describe('jumps between modules', () => {
  let harness: RouterTestingHarness;
  let router: Router;

  beforeEach(async () => {
    menuItems.set([item('tour'), item('map'), item('food')]);
    live.set({ data: 'places', receivedAt: 1, failed: false });
    epoch.set(1);
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideIcons(REGISTERED_ICONS),
        provideRouter([
          { path: '', component: HomeComponent },
          { path: ':sectionKey', component: SectionHostComponent },
        ]),
        { provide: GUEST_MODULES, useValue: MODULES },
        {
          provide: PropertyContentService,
          useValue: {
            property: () => ({ menuItems: menuItems(), settings: item('settings') }),
            moduleContent: () => ({}),
          },
        },
        { provide: ModuleDataStore, useValue: { epoch } },
        {
          provide: GuestLiveService,
          useValue: { epoch, open: () => ({ state: live, narrow: () => {}, close: () => {} }) },
        },
        { provide: HomeReturnService, useValue: {} },
        { provide: PREFERENCE_GATEWAY, useValue: { load: () => Promise.resolve(null) } },
      ],
    });
    harness = await RouterTestingHarness.create('/');
    router = TestBed.inject(Router);
    router.setUpLocationChangeListener();
  });

  const element = () => harness.fixture.nativeElement as HTMLElement;
  const text = () => element().textContent!;
  const button = (label: string) =>
    [...element().querySelectorAll('button')].find((it) => it.textContent!.trim() === label);
  const settle = () => harness.fixture.whenStable();

  async function arrive(url: string) {
    await vi.waitFor(() => expect(router.url).toBe(url));
    await settle();
  }

  async function follow(label: string, url: string) {
    button(label)!.click();
    await arrive(url);
  }

  /** As a widget does. */
  async function jumpFromWidget(url: string, params: object) {
    await router.navigateByUrl(url, jumpWith({ params, from: null, epoch: epoch() }));
    await settle();
  }

  it('opens the target with the choice, which the address does not show, and leads back', async () => {
    await harness.navigateByUrl('/tour');
    expect(button('Zurück')).toBeUndefined();

    await follow('To the map', '/map');
    expect(text()).toContain('map of See');
    expect(location.href).not.toContain('See');

    await follow('Zurück', '/tour');
    expect(text()).toContain('tour');
    expect(button('Zurück')).toBeUndefined();
  });

  it('leads back one by one after a chain, each time to what was open', async () => {
    await harness.navigateByUrl('/tour');
    await follow('To the map', '/map');
    await follow('To the food', '/food');

    await follow('Zurück', '/map');
    expect(text()).toContain('map of See');
    await follow('Zurück', '/tour');
    expect(button('Zurück')).toBeUndefined();
  });

  it('goes back once, however often it is tapped', async () => {
    await harness.navigateByUrl('/tour');
    await follow('To the map', '/map');
    const back = button('Zurück')!;
    back.click();
    back.click();
    await arrive('/tour');
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(router.url).toBe('/tour');
  });

  it('offers no way back after a widget or the sidebar', async () => {
    await jumpFromWidget('/map', { place: 'Berg' });
    expect(text()).toContain('map of Berg');
    expect(button('Zurück')).toBeUndefined();

    await follow('To the food', '/food');
    await follow('Zurück', '/map');
    expect(text()).toContain('map of Berg');
    expect(button('Zurück')).toBeUndefined();

    await harness.navigateByUrl('/tour');
    await follow('To the map', '/map');
    await harness.navigateByUrl('/food');
    expect(button('Zurück')).toBeUndefined();
  });

  it('shows no link while the room does not have the target', async () => {
    menuItems.set([item('tour')]);
    await harness.navigateByUrl('/tour');
    expect(text()).toContain('tour');
    expect(button('To the map')).toBeUndefined();

    menuItems.set([item('tour'), item('map')]);
    await settle();
    expect(button('To the map')).toBeDefined();
  });

  it('leads to the placeholder of a target without content, and back', async () => {
    menuItems.set([item('map'), item('food', null)]);
    await harness.navigateByUrl('/map');
    await follow('To the food', '/food');
    expect(text()).toContain('Bald verfügbar.');
    await follow('Zurück', '/map');
  });

  it('shows no link to something particular in a target without content', async () => {
    menuItems.set([item('tour'), item('map', null)]);
    await harness.navigateByUrl('/tour');
    expect(text()).toContain('tour');
    expect(button('To the map')).toBeUndefined();
  });

  it('leads back to what a section said it was showing, with its own way back', async () => {
    await harness.navigateByUrl('/tour');
    await follow('To the map', '/map');
    await follow('To the food at the Bach', '/food');

    await follow('Zurück', '/map');
    expect(text()).toContain('map of Bach');
    await follow('Zurück', '/tour');

    await harness.navigateByUrl('/map');
    expect(text()).toContain('map of everything');
  });

  it('makes no chain of jumps to and fro', async () => {
    await harness.navigateByUrl('/map');
    for (let i = 0; i < 3; i++) {
      await follow('To the food at the Bach', '/food');
      expect(button('Zurück')).toBeDefined();
      await follow('Show on the map', '/map');
      expect(text()).toContain('map of Tal');
      expect(button('Zurück')).toBeUndefined();
    }

    await follow('To the food at the Bach', '/food');
    await follow('Zurück', '/map');
    expect(text()).toContain('map of Bach');
    expect(button('Zurück')).toBeUndefined();
  });

  it('opens the target as usual when it cannot use the choice', async () => {
    await harness.navigateByUrl('/tour');
    await follow('To nowhere', '/map');
    expect(text()).toContain('map of everything');
    expect(button('Zurück')).toBeDefined();
  });

  it('keeps the choice and the way back while the target is loading', async () => {
    live.set(LIVE_WAITING);
    await harness.navigateByUrl('/tour');
    await follow('To the map', '/map');
    expect(text()).toContain('Wird geladen …');
    expect(button('Zurück')).toBeDefined();

    live.set({ data: 'places', receivedAt: 1, failed: false });
    await vi.waitFor(() => expect(text()).toContain('map of See'), { timeout: 2_000 });
  });

  it('does not show the next guest what the one before was looking at', async () => {
    await harness.navigateByUrl('/map');
    await follow('To the food at the Bach', '/food');
    epoch.set(2);
    await settle();
    expect(button('Zurück')).toBeUndefined();

    // the history itself outlives the guest
    TestBed.inject(Location).back();
    await arrive('/map');
    expect(text()).toContain('map of everything');
  });

  it('leaves nothing of it to the next guest', async () => {
    await harness.navigateByUrl('/tour');
    await follow('To the map', '/map');
    epoch.set(2);
    await settle();
    expect(text()).toContain('map of everything');
    expect(button('Zurück')).toBeUndefined();

    await follow('To the food', '/food');
    await follow('Zurück', '/map');
    expect(text()).toContain('map of everything');
    expect(button('Zurück')).toBeUndefined();
  });
});
