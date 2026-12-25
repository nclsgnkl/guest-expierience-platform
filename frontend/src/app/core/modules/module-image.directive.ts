import { Directive, computed, effect, inject, input, signal, untracked } from '@angular/core';

import { GuestAssetService, type HeldImage } from '../guest/guest-asset.service';

/**
 * Shows an uploaded image of the module's content by its id:
 * `<img [appModuleImage]="id" [alt]="…" />`. The box sends only the images the guest
 * view names. Until it is there, and when it cannot be had, the element keeps
 * its place and shows nothing; `#image="moduleImage"` tells by `image.url()`.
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

  private readonly assets = inject(GuestAssetService);
  private readonly held = signal<HeldImage | null>(null);

  /** `null` while there is no image to show. */
  readonly url = computed(() => this.held()?.url() ?? null);

  constructor() {
    effect((onCleanup) => {
      const assetId = this.appModuleImage();
      const image = untracked(() => this.assets.use(assetId));
      this.held.set(image);
      onCleanup(() => image.release());
    });
  }
}
