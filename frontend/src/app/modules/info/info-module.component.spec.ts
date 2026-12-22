import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { InfoModuleComponent } from './info-module.component';
import type { InfoContent } from './info.definition';

/** jsdom computes no layout, so only the DOM contract is asserted here. */
const CONTENT: InfoContent = {
  rows: [
    { label: 'Check-out', value: 'Bis 11:00 Uhr am Abreisetag' },
    { label: 'WLAN-Passwort', value: 'Meeresrauschen-77' },
  ],
};

function render(content: InfoContent) {
  TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
  const fixture = TestBed.createComponent(InfoModuleComponent);
  fixture.componentRef.setInput('content', content);
  fixture.detectChanges();
  return { fixture, element: fixture.nativeElement as HTMLElement };
}

describe('InfoModuleComponent', () => {
  beforeEach(() => TestBed.resetTestingModule());

  it('renders one dt/dd pair per row, in delivered order', () => {
    const { element } = render(CONTENT);

    const terms = [...element.querySelectorAll('dt')].map((node) => node.textContent?.trim());
    const definitions = [...element.querySelectorAll('dd')].map((node) => node.textContent?.trim());

    expect(terms).toEqual(['Check-out', 'WLAN-Passwort']);
    expect(definitions).toEqual(['Bis 11:00 Uhr am Abreisetag', 'Meeresrauschen-77']);
  });

  it('renders inside a <dl> and adds no interactive element', () => {
    const { element } = render(CONTENT);

    expect(element.querySelector('dl')).not.toBeNull();
    expect(element.querySelectorAll('button, a, input, [tabindex]')).toHaveLength(0);
  });

  it('restates nothing: the module renders no title of its own', () => {
    const { element } = render(CONTENT);

    expect(element.querySelector('h1')).toBeNull();
  });

  it('re-renders when the content arrives in another language', () => {
    const { fixture, element } = render(CONTENT);

    fixture.componentRef.setInput('content', { rows: [{ label: 'Check-out', value: 'By 11:00' }] });
    fixture.detectChanges();

    expect(element.querySelector('dd')?.textContent?.trim()).toBe('By 11:00');
  });
});
