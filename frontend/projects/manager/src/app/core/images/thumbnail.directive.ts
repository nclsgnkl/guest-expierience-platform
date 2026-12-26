import {
  DestroyRef,
  Directive,
  ElementRef,
  afterNextRender,
  effect,
  inject,
  input,
  signal,
} from '@angular/core';
import { ManagerAssetsService } from '@gxp/api-client';

/**
 * Shows the small version of an uploaded image: `<img [appThumbnail]="id" alt="" />`. The box
 * sends it for the token only, so it is fetched, as soon as it is in view, and never by a plain
 * address. Until then, and when it cannot be had, the element keeps its place and shows nothing.
 */
@Directive({
  selector: 'img[appThumbnail]',
  host: {
    decoding: 'async',
    '[attr.src]': 'url()',
    '[style.visibility]': "url() ? null : 'hidden'",
  },
})
export class ThumbnailDirective {
  /** The id of the image. */
  readonly appThumbnail = input.required<number>();

  private readonly assets = inject(ManagerAssetsService);
  private readonly seen = signal(false);
  protected readonly url = signal<string | null>(null);

  constructor() {
    const element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    const observer = new IntersectionObserver((changes) => {
      if (changes.at(-1)!.isIntersecting) {
        this.seen.set(true);
        observer.disconnect();
      }
    });
    afterNextRender(() => observer.observe(element));
    inject(DestroyRef).onDestroy(() => observer.disconnect());

    effect((onCleanup) => {
      const id = this.appThumbnail();
      if (!this.seen()) {
        return;
      }
      let url: string | null = null;
      const request = this.assets.getAssetThumbnail(id).subscribe({
        next: (image) => this.url.set((url = URL.createObjectURL(image))),
        error: () => undefined,
      });
      onCleanup(() => {
        request.unsubscribe();
        this.url.set(null);
        if (url) {
          URL.revokeObjectURL(url);
        }
      });
    });
  }
}
