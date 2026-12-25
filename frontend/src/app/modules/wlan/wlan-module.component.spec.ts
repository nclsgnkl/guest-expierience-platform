import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { qrSymbol } from '../../core/modules/qr-symbol';
import { wifiPayload } from './wifi-qr';
import { WlanModuleComponent } from './wlan-module.component';
import { WLAN_MODULE, type WlanScreen } from './wlan.definition';

const WPA = {
  ssid: ' Gäste  WLAN ',
  security: 'WPA',
  password: 'Meeresrauschen-77',
  hidden: false,
  note: {},
};

function screen(view: object): WlanScreen {
  return WLAN_MODULE.resolve(WLAN_MODULE.parse(view, 'de')!, (value) => value['de']!);
}

function render(view: object) {
  TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
  const fixture = TestBed.createComponent(WlanModuleComponent);
  fixture.componentRef.setInput('content', screen(view));
  fixture.detectChanges();
  return { fixture, element: fixture.nativeElement as HTMLElement };
}

const texts = (element: HTMLElement, selector: string) =>
  [...element.querySelectorAll(selector)].map((node) => node.textContent);

describe('WlanModuleComponent', () => {
  beforeEach(() => TestBed.resetTestingModule());

  it('shows name and password exactly, and the QR code of just these', () => {
    const { element } = render(WPA);

    expect(texts(element, 'dt')).toEqual(['Netzwerk', 'Passwort']);
    expect(texts(element, 'dd')).toEqual([' Gäste  WLAN ', 'Meeresrauschen-77']);
    expect(element.querySelector('path')?.getAttribute('d')).toBe(
      qrSymbol(wifiPayload(screen(WPA))).path,
    );
    expect(element.querySelector('svg')?.getAttribute('aria-label')).toBeTruthy();
    expect(element.querySelector('p')).toBeNull();
  });

  it('says an open network needs no password, and has no password row', () => {
    const { element } = render({ ...WPA, security: 'OPEN', password: null });

    expect(texts(element, 'dt')).toEqual(['Netzwerk']);
    expect(element.textContent).toContain('kein Passwort nötig');
  });

  it('explains a hidden network and shows the note', () => {
    const { element } = render({ ...WPA, hidden: true, note: { de: 'Router im Flur' } });

    expect(element.textContent).toContain('Netzwerk hinzufügen');
    expect(element.textContent).toContain('Router im Flur');
  });

  it('draws a new code when the network changes', () => {
    const { fixture, element } = render(WPA);
    const before = element.querySelector('path')?.getAttribute('d');

    fixture.componentRef.setInput('content', screen({ ...WPA, password: 'neues-passwort' }));
    fixture.detectChanges();

    expect(element.querySelector('path')?.getAttribute('d')).not.toBe(before);
  });
});
