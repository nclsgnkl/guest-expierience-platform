import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { provideIcons } from '@ng-icons/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { PropertyContentService } from '../../../core/content/property-content.service';
import { GuestLiveService } from '../../../core/guest/guest-live.service';
import { REGISTERED_ICONS } from '../../../core/icons/registered-icons';
import { PREFERENCE_GATEWAY } from '../../../core/preferences/preference-gateway';
import { WidgetFrameComponent } from './widget-frame.component';

/** The title's icon and the way to the settings; the rest of the frame is tested in its column. */
describe('WidgetFrameComponent', () => {
  const offline = signal(false);
  const opened = vi.fn();

  beforeEach(() => {
    offline.set(false);
    opened.mockClear();
    TestBed.resetTestingModule();
  });

  function render(settingsVersion: string | null, module: object | null = {}, look: object = {}) {
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideIcons(REGISTERED_ICONS),
        { provide: Router, useValue: {} },
        { provide: PropertyContentService, useValue: {} },
        { provide: GuestLiveService, useValue: { offline } },
        { provide: PREFERENCE_GATEWAY, useValue: { load: () => Promise.resolve(null) } },
      ],
    });
    const fixture = TestBed.createComponent(WidgetFrameComponent);
    fixture.componentRef.setInput('widget', {
      module: 'm',
      widget: 'w',
      title: 'Wetter',
      settingsVersion,
    });
    fixture.componentRef.setInput('section', { id: 'm', route: '/m', module });
    fixture.componentRef.setInput('definition', { component: class {}, height: 9, ...look });
    fixture.componentInstance.settingsOpened.subscribe(opened);
    fixture.detectChanges();
    return {
      fixture,
      icon: () =>
        (fixture.nativeElement as HTMLElement).querySelector('header ng-icon + .widget__title'),
      button: () =>
        (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>(
          'button[aria-label="Wetter: Einstellungen"]',
        ),
    };
  }

  it('has an icon before its title only when the module names one', () => {
    expect(render(null).icon()).toBeNull();
    TestBed.resetTestingModule();
    expect(render(null, {}, { icon: 'phosphorCloudSun' }).icon()?.textContent).toBe('Wetter');
  });

  it('is there only for a widget that has settings and content', () => {
    expect(render(null).button()).toBeNull();
    TestBed.resetTestingModule();
    expect(render('v1', null).button()).toBeNull();
    TestBed.resetTestingModule();
    render('v1').button()!.click();
    expect(opened).toHaveBeenCalledTimes(1);
  });

  it('is locked without the box and free again once it is back', () => {
    offline.set(true);
    const { fixture, button } = render('v1');
    button()!.click();
    expect(button()!.disabled).toBe(true);
    expect(opened).not.toHaveBeenCalled();

    offline.set(false);
    fixture.detectChanges();
    expect(button()!.disabled).toBe(false);
  });
});
