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

/** The way to a widget's settings; the rest of the frame is tested in its column. */
describe('WidgetFrameComponent', () => {
  const offline = signal(false);
  const opened = vi.fn();

  beforeEach(() => {
    offline.set(false);
    opened.mockClear();
    TestBed.resetTestingModule();
  });

  function render(settings: boolean, module: object | null = {}) {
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
    fixture.componentRef.setInput('widget', { module: 'm', widget: 'w', title: 'Wetter' });
    fixture.componentRef.setInput('section', { id: 'm', route: '/m', module });
    fixture.componentRef.setInput('definition', { component: class {}, height: 9 });
    fixture.componentRef.setInput('settings', settings);
    fixture.componentInstance.settingsOpened.subscribe(opened);
    fixture.detectChanges();
    return {
      fixture,
      button: () =>
        (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>(
          'button[aria-label="Wetter: Einstellungen"]',
        ),
    };
  }

  it('is there only for a widget that has settings and content', () => {
    expect(render(false).button()).toBeNull();
    TestBed.resetTestingModule();
    expect(render(true, null).button()).toBeNull();
    TestBed.resetTestingModule();
    render(true).button()!.click();
    expect(opened).toHaveBeenCalledTimes(1);
  });

  it('is locked without the box and free again once it is back', () => {
    offline.set(true);
    const { fixture, button } = render(true);
    button()!.click();
    expect(button()!.disabled).toBe(true);
    expect(opened).not.toHaveBeenCalled();

    offline.set(false);
    fixture.detectChanges();
    expect(button()!.disabled).toBe(false);
  });
});
