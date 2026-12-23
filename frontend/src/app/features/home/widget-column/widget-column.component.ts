import {
  ChangeDetectorRef,
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  computed,
  effect,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { NgIcon } from '@ng-icons/core';

import { PropertyContentService } from '../../../core/content/property-content.service';
import { GuestLiveService } from '../../../core/guest/guest-live.service';
import { widgetKey } from '../../../core/guest/module-data.store';
import { HomeReturnService } from '../../../core/home-return/home-return.service';
import { TranslationService } from '../../../core/i18n/translation.service';
import { GUEST_MODULES } from '../../../core/modules/module-api';
import { easeOut } from '../../../core/modules/motion';
import { NoticeSpaceService } from '../../../layout/notice-space';
import { WidgetFrameComponent } from '../widget-frame/widget-frame.component';
import { arrange, visibility } from './arrange';

/** The way back to the top takes this long, however far it is. */
export const RETURN_MS = 250;
const STRIP_REM = 1.75;

/**
 * Home's widgets, one below the other (`docs/design/screens-inhouse/module-system.md`
 * -> Column). It snaps with one at the top; when nobody has touched the kiosk
 * for a while, it glides back to the first.
 */
@Component({
  selector: 'app-widget-column',
  imports: [NgIcon, WidgetFrameComponent],
  templateUrl: './widget-column.component.html',
  styleUrl: './widget-column.component.css',
  host: {
    '[class.widget-column--below-notice]': 'notice() !== null',
    '[style.--widget-column-notice]': '(notice() ?? 0) + "px"',
  },
})
export class WidgetColumnComponent {
  private readonly content = inject(PropertyContentService);
  private readonly modules = inject(GUEST_MODULES);
  private readonly epoch = inject(GuestLiveService).epoch;
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly changes = inject(ChangeDetectorRef);
  private readonly view = viewChild.required<ElementRef<HTMLElement>>('view');
  private readonly list = viewChild.required<ElementRef<HTMLElement>>('list');
  protected readonly t = inject(TranslationService).t;
  protected readonly notice = inject(NoticeSpaceService).height;
  protected readonly stripHeight = STRIP_REM;

  protected readonly entries = computed(() => {
    const { home, menuItems } = this.content.property();
    const epoch = this.epoch();
    return (home?.widgets ?? []).flatMap((widget) => {
      const section = menuItems.find((item) => item.id === widget.module);
      const definition = this.modules.find((module) => module.key === widget.module)?.widgets?.[
        widget.widget
      ];
      // every guest gets widgets of their own
      const id = `${epoch}:${widgetKey(widget.module, widget.widget)}`;
      return section && definition ? [{ id, widget, section, definition }] : [];
    });
  });

  /** The column as it is on screen, in px. */
  private readonly measured = signal({ available: 0, rem: 16, gap: 0 });

  protected readonly arrangement = computed(() => {
    const { available, rem, gap } = this.measured();
    const wanted = this.entries().map(({ definition }) => definition.height * rem);
    return arrange(wanted, available, gap, STRIP_REM * rem);
  });

  protected readonly scrolled = signal(0);
  protected readonly visible = computed(() => visibility(this.arrangement(), this.scrolled()));

  protected readonly returning = signal(false);
  private frame: number | undefined;
  private top: number | null = null;

  constructor() {
    // measured before the first paint, and with every change before that is painted
    afterNextRender({ read: () => this.measure() });
    const observer = new ResizeObserver(() => {
      this.measure();
      this.changes.detectChanges();
    });
    observer.observe(this.host);
    inject(DestroyRef).onDestroy(() => {
      observer.disconnect();
      cancelAnimationFrame(this.frame!);
    });

    const { homeResets } = inject(HomeReturnService);
    const before = untracked(homeResets);
    effect(() => {
      if (homeResets() !== before) {
        untracked(() => this.returnToTop());
      }
    });
  }

  private measure(): void {
    const style = getComputedStyle(this.host);
    const top = parseFloat(style.paddingTop) || 0;
    this.measured.set({
      available: this.host.getBoundingClientRect().height - top,
      rem: parseFloat(style.fontSize) || 16,
      gap: parseFloat(getComputedStyle(this.list().nativeElement).rowGap) || 0,
    });
    this.glideFrom(this.top ?? top, top);
    this.top = top;
  }

  /** The pill or banner came or went. */
  private glideFrom(before: number, now: number): void {
    const view = this.view().nativeElement;
    const timing = Math.abs(before - now) > 1 && easeOut(view);
    if (timing) {
      view.animate([{ transform: `translateY(${before - now}px)` }, { transform: 'none' }], timing);
    }
  }

  /** Lists within the widgets start over as well. */
  private returnToTop(): void {
    if (this.returning()) {
      return;
    }
    const view = this.view().nativeElement;
    const from = view.scrollTop;
    const arrived = () => {
      this.returning.set(false);
      this.host.querySelectorAll('.widget-list').forEach((list) => (list.scrollTop = 0));
    };
    if (from === 0 || globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      view.scrollTop = 0;
      arrived();
      return;
    }
    this.returning.set(true);
    const start = performance.now();
    const step = () => {
      const time = Math.min(1, (performance.now() - start) / RETURN_MS);
      view.scrollTop = from * (1 - easeInOut(time));
      if (time < 1) {
        this.frame = requestAnimationFrame(step);
      } else {
        arrived();
      }
    };
    this.frame = requestAnimationFrame(step);
  }
}

function easeInOut(time: number): number {
  return time < 0.5 ? 2 * time * time : 1 - 2 * (1 - time) ** 2;
}
