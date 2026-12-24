import { Component, provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';

import { CONDITIONS, type Condition } from './forecast';
import type { PictureSize } from './pictures';
import { WeatherPictureComponent } from './weather-picture.component';

/** Two alike, as two dry days in the list. */
@Component({
  imports: [WeatherPictureComponent],
  template: `
    <app-weather-picture [condition]="condition()" [night]="night()" [size]="size()" />
    <app-weather-picture [condition]="condition()" [night]="night()" [size]="size()" />
  `,
})
class HostComponent {
  readonly condition = signal<Condition>('clear');
  readonly night = signal(false);
  readonly size = signal<PictureSize>('symbol');
}

function render(condition: Condition, night: boolean, size: PictureSize) {
  TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
  const fixture = TestBed.createComponent(HostComponent);
  fixture.componentInstance.condition.set(condition);
  fixture.componentInstance.night.set(night);
  fixture.componentInstance.size.set(size);
  fixture.detectChanges();
  return [...(fixture.nativeElement as HTMLElement).querySelectorAll('svg')];
}

const parts = (svg: SVGElement) => svg.querySelectorAll(':scope > :not(defs)');
const fills = (svg: SVGElement) =>
  [...parts(svg)].map((part) => (part as SVGElement).style.fill).filter((fill) => fill !== '');

describe('WeatherPictureComponent', () => {
  describe.each(['picture', 'symbol'] as const)('as a %s', (size) => {
    it.each(
      CONDITIONS.flatMap((condition) => [[condition, false] as const, [condition, true] as const]),
    )('draws %s (night: %s) with gradients of its own', (condition, night) => {
      const svgs = render(condition, night, size);
      const ids = svgs.map((svg) => [...svg.querySelectorAll('[id]')].map(({ id }) => id));

      expect(new Set(ids.flat()).size).toBe(ids.flat().length);
      svgs.forEach((svg, i) => {
        expect(parts(svg).length).toBeGreaterThan(0);
        const used = fills(svg).flatMap((fill) => /url\("?#([^")]+)"?\)/.exec(fill)?.[1] ?? []);
        expect(used.length).toBeGreaterThan(0);
        expect(ids[i]).toEqual(expect.arrayContaining(used));
      });
    });

    it('shows the moon by night where the sun is by day', () => {
      for (const condition of ['clear', 'partly-cloudy', 'cloudy', 'showers'] as const) {
        for (const night of [true, false]) {
          const [svg] = render(condition, night, size);
          expect(fills(svg!).some((fill) => fill.includes('-moon'))).toBe(night);
          expect(fills(svg!).some((fill) => fill.includes('-sun'))).toBe(!night);
          TestBed.resetTestingModule();
        }
      }
    });
  });

  it('is hidden from screen readers', () => {
    expect(render('rain', false, 'symbol')[0]!.getAttribute('aria-hidden')).toBe('true');
  });
});
