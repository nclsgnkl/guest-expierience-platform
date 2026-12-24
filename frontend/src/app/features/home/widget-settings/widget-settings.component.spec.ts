import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideIcons } from '@ng-icons/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PropertyContentService } from '../../../core/content/property-content.service';
import type { SettingField, WidgetSettings } from '../../../core/content/widget-settings';
import { REGISTERED_ICONS } from '../../../core/icons/registered-icons';
import { LOADING_DELAY_MS, LOADING_MIN_MS } from '../../../core/modules/loading-spinner.component';
import { PREFERENCE_GATEWAY } from '../../../core/preferences/preference-gateway';
import { WidgetSettingsComponent } from './widget-settings.component';

const same = (label: string) => ({ de: label, en: label });
const choice = (value: string, ...availableFor: string[]) => ({
  value,
  label: same(value),
  availableFor,
});

const STOP: SettingField = {
  name: 'stop',
  kind: 'single',
  label: { de: 'Haltestelle', en: 'Stop' },
  hint: null,
  dependsOn: null,
  choices: ['Ortsmitte', 'Arkaden', 'Kirche'].map((stop) => choice(stop)),
};
const LINES: SettingField = {
  name: 'lines',
  kind: 'multiple',
  label: { de: 'Linien', en: 'Lines' },
  hint: { de: 'Keine gewählt: alle', en: 'None selected: all' },
  dependsOn: 'stop',
  choices: [
    choice('7', 'Ortsmitte', 'Arkaden'),
    choice('16', 'Ortsmitte'),
    choice('19', 'Ortsmitte'),
    choice('2', 'Arkaden'),
  ],
};
const WIND: SettingField = {
  name: 'wind',
  kind: 'toggle',
  label: { de: 'Wind anzeigen', en: 'Show wind' },
  hint: null,
  dependsOn: null,
  choices: [],
};

describe('WidgetSettingsComponent', () => {
  const language = signal('de');
  const done = vi.fn();

  beforeEach(() => {
    language.set('de');
    done.mockClear();
    TestBed.resetTestingModule();
  });

  afterEach(() => vi.useRealTimers());

  function open(fields: SettingField[] | null, values: WidgetSettings['values']) {
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideIcons(REGISTERED_ICONS),
        {
          provide: PropertyContentService,
          useValue: { text: (value: Record<string, string>) => value[language()] },
        },
        { provide: PREFERENCE_GATEWAY, useValue: { load: () => Promise.resolve(null) } },
      ],
    });
    const fixture = TestBed.createComponent(WidgetSettingsComponent);
    fixture.componentRef.setInput('title', 'Abfahrten');
    fixture.componentRef.setInput('settings', fields && { fields, values });
    fixture.componentInstance.done.subscribe(done);
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    const buttons = () => [...element.querySelectorAll('button')];
    const named = (label: string) =>
      buttons().find((button) => button.textContent!.trim() === label)!;
    return {
      fixture,
      buttons,
      named,
      text: () => element.textContent!,
      group: (label: string) => element.querySelector(`[aria-label="${label}"]`),
      chosen: () =>
        buttons()
          .filter((button) => button.getAttribute('aria-checked') === 'true')
          .map((button) => button.textContent!.trim()),
      tap(label: string) {
        named(label).click();
        fixture.detectChanges();
      },
    };
  }

  it('sets a switch, one of several and several, and hands over every field', () => {
    const side = open([STOP, LINES, WIND], { stop: ['Ortsmitte'], lines: ['19'], wind: [] });
    expect(side.chosen()).toEqual(['Ortsmitte', '19']);

    side.tap('Wind anzeigen');
    side.tap('7');
    side.tap('16');
    side.tap('16');
    side.tap('Fertig');

    expect(done).toHaveBeenCalledExactlyOnceWith({
      stop: ['Ortsmitte'],
      lines: ['7', '19'],
      wind: ['true'],
    });
  });

  it('says how many are chosen, and what it means to choose none', () => {
    const side = open([STOP, LINES], { stop: ['Ortsmitte'], lines: ['19'] });
    expect(side.text()).toContain('1 gewählt');
    side.tap('19');
    expect(side.text()).toContain('Keine gewählt: alle');

    TestBed.resetTestingModule();
    const silent = open([STOP, { ...LINES, hint: null }], { stop: ['Ortsmitte'], lines: [] });
    expect(silent.text()).toContain('0 gewählt');
  });

  it('changes the lines with the stop, and brings back what was chosen for the one before', () => {
    const side = open([STOP, LINES], { stop: ['Ortsmitte'], lines: ['7', '19'] });

    side.tap('Arkaden');
    expect(side.chosen()).toEqual(['Arkaden', '7']);
    expect(side.named('2')).toBeDefined();
    expect(side.named('19')).toBeUndefined();
    expect(side.text()).toContain('1 gewählt');

    side.tap('Kirche'); // has no lines
    expect(side.group('Linien')).toBeNull();

    side.tap('Ortsmitte');
    expect(side.chosen()).toEqual(['Ortsmitte', '7', '19']);
  });

  it('takes a line along that only the other stop has at the moment', () => {
    // the timetable does not know Kirche, where line 7 was chosen
    const side = open([STOP, LINES], { stop: ['Kirche'], lines: ['7'] });
    expect(side.group('Linien')).toBeNull();
    side.tap('Fertig');
    expect(done).toHaveBeenLastCalledWith(null);

    side.tap('Arkaden');
    expect(side.chosen()).toEqual(['Arkaden', '7']);
    side.tap('Fertig');
    expect(done).toHaveBeenLastCalledWith({ stop: ['Arkaden'], lines: ['7'] });
  });

  it('hands over nothing of what the new stop does not have', () => {
    const side = open([STOP, LINES], { stop: ['Ortsmitte'], lines: ['7', '19'] });
    side.tap('Arkaden');
    side.tap('Fertig');
    expect(done).toHaveBeenCalledExactlyOnceWith({ stop: ['Arkaden'], lines: ['7'] });
  });

  it('hides the only stop, but hands it over', () => {
    const side = open([{ ...STOP, choices: STOP.choices!.slice(0, 1) }, LINES], {
      stop: ['Ortsmitte'],
      lines: [],
    });
    expect(side.group('Haltestelle')).toBeNull();
    side.tap('7');
    side.tap('Fertig');
    expect(done).toHaveBeenCalledExactlyOnceWith({ stop: ['Ortsmitte'], lines: ['7'] });
  });

  it('reports no change after there and back', () => {
    const side = open([STOP, LINES], { stop: ['Ortsmitte'], lines: ['19', '7'] });
    side.tap('19');
    side.tap('19');
    side.tap('Fertig');
    expect(done).toHaveBeenCalledExactlyOnceWith(null);
  });

  it('is locked without the box, keeping what was chosen; only "done" is free', () => {
    const side = open([STOP, LINES, WIND], { stop: ['Ortsmitte'], lines: [], wind: [] });
    side.tap('7');
    side.fixture.componentRef.setInput('locked', true);
    side.fixture.detectChanges();

    expect(side.chosen()).toEqual(['Ortsmitte', '7']);
    expect(side.buttons().filter((button) => !button.disabled)).toEqual([side.named('Fertig')]);
  });

  it('hands over nothing while the settings load, and until a shown spinner has had its time', () => {
    vi.useFakeTimers();
    const side = open(null, {});
    side.tap('Fertig');
    expect(done).toHaveBeenLastCalledWith(null);

    vi.advanceTimersByTime(LOADING_DELAY_MS + 100);
    side.fixture.componentRef.setInput('settings', {
      fields: [STOP],
      values: { stop: ['Arkaden'] },
    });
    side.fixture.detectChanges();
    expect(side.text()).toContain('Wird geladen …');
    side.tap('Fertig');
    expect(done).toHaveBeenLastCalledWith(null);

    vi.advanceTimersByTime(LOADING_MIN_MS);
    side.fixture.detectChanges();
    expect(side.text()).not.toContain('Wird geladen …');
    expect(side.chosen()).toEqual(['Arkaden']);
  });

  it('shows settings that come in quickly at once', () => {
    vi.useFakeTimers();
    const side = open(null, {});
    vi.advanceTimersByTime(LOADING_DELAY_MS - 100);
    side.fixture.componentRef.setInput('settings', {
      fields: [STOP],
      values: { stop: ['Arkaden'] },
    });
    side.fixture.detectChanges();
    expect(side.chosen()).toEqual(['Arkaden']);
  });

  it('follows the language', () => {
    const side = open([STOP, LINES], { stop: ['Ortsmitte'], lines: [] });
    language.set('en');
    side.fixture.detectChanges();
    expect(side.group('Lines')).not.toBeNull();
    expect(side.text()).toContain('None selected: all');
  });
});
