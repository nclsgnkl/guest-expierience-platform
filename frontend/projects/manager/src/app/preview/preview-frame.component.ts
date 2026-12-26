import {
  Component,
  DOCUMENT,
  DestroyRef,
  ElementRef,
  afterNextRender,
  computed,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import type { LanguageCode } from '@gxp/api-client';

import { TextService } from '../core/i18n/text.service';

export type PreviewTheme = 'light' | 'dark';

export interface PreviewLook {
  readonly language: LanguageCode;
  readonly theme: PreviewTheme;
}

/** What the guest app says; its half is `frontend/src/app/core/preview/`. */
type FromGuestApp =
  | { readonly gxpPreview: 'ready' }
  | ({ readonly gxpPreview: 'shown' } & PreviewLook)
  | { readonly gxpPreview: 'ended' };

/** The smallest tablet the guest app is made for: what has room there has it everywhere. */
const TABLET = { width: 1024, height: 768 };

/**
 * The guest app itself, as large as on a tablet and scaled to the room there is. It gets the
 * token by a message, never in its address, and only once it has asked for it. For another
 * token there is another frame: build this component anew. It needs the packaged app: `ng serve`
 * has no guest app at the same address.
 */
@Component({
  selector: 'app-preview-frame',
  template: `
    <div
      class="tablet"
      [style.width.px]="tablet.width * scale()"
      [style.height.px]="tablet.height * scale()"
    >
      <iframe
        #frame
        src="/"
        [title]="t('preview.screen')"
        [style.width.px]="tablet.width"
        [style.height.px]="tablet.height"
        [style.transform]="'scale(' + scale() + ')'"
      ></iframe>
    </div>
  `,
  styles: `
    :host {
      display: block;
      overflow: auto;
    }

    .tablet {
      overflow: hidden;
      margin: 0 auto;
      border-radius: 0.75rem;
      background: var(--color-neutral-surface);
    }

    iframe {
      display: block;
      border: 0;
      transform-origin: 0 0;
    }
  `,
})
export class PreviewFrameComponent {
  readonly token = input.required<string>();
  /** How it starts; what is missing is as it is for the guest. */
  readonly look = input<Partial<PreviewLook>>({});
  /** In its real size, to be moved about, instead of all of it. */
  readonly large = input(false);
  /** What it shows, also after something was tapped in it. */
  readonly shown = output<PreviewLook>();
  readonly ended = output<void>();
  /** Whether it is too small to read and to hit when all of it shows. */
  readonly small = output<boolean>();

  protected readonly t = inject(TextService).t;
  protected readonly tablet = TABLET;
  private readonly document = inject(DOCUMENT);
  private readonly origin = this.document.location.origin;
  private readonly frame = viewChild.required<ElementRef<HTMLIFrameElement>>('frame');
  private readonly fitting = signal(0);
  protected readonly scale = computed(() => (this.large() ? 1 : this.fitting()));

  constructor() {
    const window = this.document.defaultView!;
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

    const listen = ({ source, origin, data }: MessageEvent) => {
      if (source === this.frame().nativeElement.contentWindow && origin === this.origin) {
        this.hear(data as FromGuestApp | null);
      }
    };
    window.addEventListener('message', listen);

    const observer = new ResizeObserver(() => {
      const { offsetWidth: width, offsetHeight: height } = host;
      const fitting = Math.min(1, width / TABLET.width, height / TABLET.height);
      this.fitting.set(fitting);
      this.small.emit(fitting < 0.6);
    });
    afterNextRender({ read: () => observer.observe(host) });

    inject(DestroyRef).onDestroy(() => {
      window.removeEventListener('message', listen);
      observer.disconnect();
    });
  }

  show(change: Partial<PreviewLook>): void {
    this.say({ gxpPreview: 'show', ...change });
  }

  private hear(message: FromGuestApp | null): void {
    switch (message?.gxpPreview) {
      case 'ready':
        this.say({ gxpPreview: 'start', token: this.token(), ...this.look() });
        break;
      case 'shown':
        this.shown.emit({ language: message.language, theme: message.theme });
        break;
      case 'ended':
        this.ended.emit();
        break;
    }
  }

  /** The browser hands it over only to a page of the box. */
  private say(message: object): void {
    this.frame().nativeElement.contentWindow?.postMessage(message, this.origin);
  }
}
