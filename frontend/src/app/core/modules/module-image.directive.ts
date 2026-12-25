import {
  DestroyRef,
  Directive,
  ElementRef,
  booleanAttribute,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';

import { GuestAssetService, type HeldImage } from '../guest/guest-asset.service';

/**
 * Shows an uploaded image of the module's content by its id:
 * `<img [appModuleImage]="id" [alt]="…" />`. The box sends only the images the guest
 * view names. Until it is there, and when it cannot be had, the element keeps
 * its place and shows nothing; `#image="moduleImage"` tells by `image.url()`.
 *
 * It is fetched once it is in view or at most a scroller's length away. In a list
 * `small` saves the memory of the full size.
 */
@Directive({
  selector: 'img[appModuleImage]',
  exportAs: 'moduleImage',
  host: {
    decoding: 'async',
    '[attr.src]': 'url()',
    '[style.visibility]': "url() === null ? 'hidden' : null",
  },
})
export class ModuleImageDirective {
  readonly appModuleImage = input.required<number>();
  readonly small = input(false, { transform: booleanAttribute });

  private readonly assets = inject(GuestAssetService);
  private readonly held = signal<HeldImage | null>(null);
  private readonly near = signal(false);

  /** `null` while there is no image to show. */
  readonly url = computed(() => this.held()?.url() ?? null);

  constructor() {
    const observer = new IntersectionObserver(
      (changes) => this.near.set(changes.at(-1)!.isIntersecting),
      { scrollMargin: '100%' },
    );
    observer.observe(inject<ElementRef<HTMLElement>>(ElementRef).nativeElement);
    inject(DestroyRef).onDestroy(() => observer.disconnect());

    effect((onCleanup) => {
      const assetId = this.appModuleImage();
      if (!this.near()) {
        this.held.set(null);
        return;
      }
      const small = this.small();
      const image = untracked(() => this.assets.use(assetId, small));
      this.held.set(image);
      onCleanup(() => image.release());
    });
  }
}
