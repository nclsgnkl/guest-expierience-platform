import { Component, provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { GuestAssetService } from '../guest/guest-asset.service';
import { ModuleImageDirective } from './module-image.directive';

@Component({
  imports: [ModuleImageDirective],
  template: `<img small [appModuleImage]="id()" alt="" />`,
})
class HostComponent {
  readonly id = signal(7);
}

describe('ModuleImageDirective', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('asks for the image only near the visible area, and gives it back away from there', async () => {
    let scrolled!: (near: boolean) => void;
    const disconnect = vi.fn();
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(report: (changes: { isIntersecting: boolean }[]) => void) {
          scrolled = (near) => report([{ isIntersecting: !near }, { isIntersecting: near }]);
        }
        observe = () => undefined;
        disconnect = disconnect;
      },
    );
    const release = vi.fn();
    const use = vi.fn(() => ({ url: signal('blob:7'), release }));
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        { provide: GuestAssetService, useValue: { use } },
      ],
    });
    const fixture = TestBed.createComponent(HostComponent);
    await fixture.whenStable();
    const image = fixture.nativeElement.querySelector('img') as HTMLImageElement;
    expect(use).not.toHaveBeenCalled();

    scrolled(true);
    await fixture.whenStable();
    expect(use).toHaveBeenCalledExactlyOnceWith(7, true);
    expect(image.getAttribute('src')).toBe('blob:7');
    expect(release).not.toHaveBeenCalled();

    scrolled(false);
    await fixture.whenStable();
    expect(image.hasAttribute('src')).toBe(false);
    expect(release).toHaveBeenCalledOnce();

    fixture.destroy();
    expect(release).toHaveBeenCalledOnce();
    expect(disconnect).toHaveBeenCalledOnce();
  });

  it('shows the image once it is there and gives each one back', async () => {
    const released: number[] = [];
    const urls = new Map([7, 8].map((id) => [id, signal<string | null>(null)]));
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        {
          provide: GuestAssetService,
          useValue: {
            use: (id: number) => ({ url: urls.get(id)!, release: () => released.push(id) }),
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(HostComponent);
    await fixture.whenStable();
    const image = fixture.nativeElement.querySelector('img') as HTMLImageElement;
    expect(image.hasAttribute('src')).toBe(false);
    expect(image.style.visibility).toBe('hidden');

    urls.get(7)!.set('blob:7');
    await fixture.whenStable();
    expect(image.getAttribute('src')).toBe('blob:7');
    expect(image.style.visibility).toBe('');

    fixture.componentInstance.id.set(8);
    await fixture.whenStable();
    expect(image.hasAttribute('src')).toBe(false);
    expect(released).toEqual([7]);

    fixture.destroy();
    expect(released).toEqual([7, 8]);
  });
});
