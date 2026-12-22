import { Component, input, provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, UrlSegment } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { beforeEach, describe, expect, it } from 'vitest';

import { PropertyContentService } from '../../core/content/property-content.service';
import type { ResolvedMenuItem, ResolvedPropertyConfig } from '../../core/content/property.model';
import { GUEST_MODULES, type ModuleDefinition } from '../../core/modules/module-api';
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
    item('umgebung', '/umgebung', null),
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

class MockPropertyContentService {
  readonly property = signal<ResolvedPropertyConfig>(TEST_PROPERTY).asReadonly();
}

function segmentsOf(path: string): UrlSegment[] {
  return path
    .split('/')
    .filter((part) => part !== '')
    .map((part) => new UrlSegment(part, {}));
}

function renderAtUrl(path: string) {
  const url = new BehaviorSubject<UrlSegment[]>(segmentsOf(path));

  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      { provide: PropertyContentService, useClass: MockPropertyContentService },
      { provide: GUEST_MODULES, useValue: [NOTE_MODULE] },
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

  const fixture = TestBed.createComponent(SectionHostComponent);
  fixture.detectChanges();
  const element = fixture.nativeElement as HTMLElement;
  return { fixture, element, url, text: () => element.textContent ?? '' };
}

describe('SectionHostComponent', () => {
  beforeEach(() => TestBed.resetTestingModule());

  it('renders the section title and the module screen with its content', () => {
    const { element, text } = renderAtUrl('/info');

    expect(element.querySelector('h1')?.textContent).toContain('info-Label');
    expect(element.querySelector('app-note-module')).not.toBeNull();
    expect(text()).toContain('Meeresrauschen-77');
    /* The module arm never renders the placeholder. */
    expect(text()).not.toContain('Bald verfügbar.');
  });

  it('renders the placeholder for a claimed route with nothing to show', () => {
    const { element, text } = renderAtUrl('/umgebung');

    expect(element.querySelector('app-note-module')).toBeNull();
    /* The sidebar entry is untouched — the section still has its own label. */
    expect(text()).toContain('umgebung-Label');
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

    url.next(segmentsOf('/umgebung'));
    fixture.detectChanges();

    expect(element.querySelector('app-note-module')).toBeNull();
    expect(element.textContent).toContain('Bald verfügbar.');
  });
});
