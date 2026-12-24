import {
  ChangeDetectorRef,
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  computed,
  effect,
  inject,
  linkedSignal,
  signal,
  untracked,
  viewChild,
  viewChildren,
} from '@angular/core';
import { NgIcon } from '@ng-icons/core';

import { PropertyContentService } from '../../../core/content/property-content.service';
import type { ResolvedWidget } from '../../../core/content/property.model';
import {
  usable,
  type SettingValues,
  type WidgetSettings,
} from '../../../core/content/widget-settings';
import { GuestLiveService } from '../../../core/guest/guest-live.service';
import { widgetKey } from '../../../core/guest/module-data.store';
import { WidgetSettingsService } from '../../../core/guest/widget-settings.service';
import { HomeReturnService } from '../../../core/home-return/home-return.service';
import type { TranslationKey } from '../../../core/i18n/translation.model';
import { TranslationService } from '../../../core/i18n/translation.service';
import { GUEST_MODULES } from '../../../core/modules/module-api';
import { easeOut } from '../../../core/modules/motion';
import { NoticeSpaceService } from '../../../layout/notice-space';
import { WidgetFrameComponent, type OpenSettings } from '../widget-frame/widget-frame.component';
import { arrange, unfold, visibility, type Arrangement, type Unfolded } from './arrange';

/** The way back to the top takes this long, however far it is. */
export const RETURN_MS = 250;
const STRIP_REM = 1.75;

interface Opened {
  /** Every opening has its own: a late answer to an earlier one changes nothing. */
  readonly nr: number;
  /** Of the entry. */
  readonly id: string;
  /** `null` while they load. */
  readonly settings: WidgetSettings | null;
  /** What the settings side needs, in px; `null` until it is drawn. */
  readonly needed: number | null;
  /** That is for the settings, no longer for the loading state. */
  readonly fitted: boolean;
  readonly side: OpenSettings['side'];
  readonly closing: boolean;
  readonly saving: boolean;
}

/**
 * Home's widgets, one below the other (`docs/design/screens-inhouse/module-system.md`
 * -> Column). It snaps with one at the top; when nobody has touched the kiosk
 * for a while, it glides back to the first. One of them at a time can turn to its
 * settings: the column then holds still and makes room, all by moving what is
 * there (`transform`), so that nothing but that widget is laid out anew.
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
  private readonly live = inject(GuestLiveService);
  private readonly widgetSettings = inject(WidgetSettingsService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly changes = inject(ChangeDetectorRef);
  private readonly view = viewChild.required<ElementRef<HTMLElement>>('view');
  private readonly list = viewChild.required<ElementRef<HTMLElement>>('list');
  private readonly frames = viewChildren(WidgetFrameComponent);
  protected readonly t = inject(TranslationService).t;
  protected readonly notice = inject(NoticeSpaceService).height;
  protected readonly stripHeight = STRIP_REM;

  protected readonly entries = computed(() => {
    const { home, menuItems } = this.content.property();
    const epoch = this.live.epoch();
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

  /** Its widget may be gone, or the guest: only `open` counts. */
  private readonly opened = signal<Opened | null>(null);
  private readonly openIndex = computed(() =>
    this.entries().findIndex(({ id }) => id === this.opened()?.id),
  );

  private readonly place = linkedSignal<
    {
      arrangement: Arrangement;
      scrolled: number;
      i: number;
      needed: number | null;
      fitted: boolean;
    },
    Unfolded | null
  >({
    source: () => ({
      arrangement: this.arrangement(),
      scrolled: this.scrolled(),
      i: this.openIndex(),
      needed: this.opened()?.needed ?? null,
      fitted: this.opened()?.fitted ?? false,
    }),
    computation: ({ arrangement, scrolled, i, needed }, previous) =>
      i < 0 || needed === null
        ? null
        : unfold(arrangement, scrolled, i, needed, previous?.source.fitted ? previous.value : null),
  });

  protected readonly open = computed<(OpenSettings & { i: number; up: number }) | null>(() => {
    const opened = this.opened();
    const i = this.openIndex();
    if (opened === null || i < 0) {
      return null;
    }
    const { settings, side, saving, closing } = opened;
    const place = this.place();
    const room = place && !closing ? { grow: place.grow, up: place.up } : { grow: 0, up: 0 };
    return { settings, side, saving, i, ...room, long: place?.long ?? false };
  });
  private openings = 0;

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
        untracked(() => this.startOver());
      }
    });
    effect(() => {
      if (this.opened() !== null && this.openIndex() < 0) {
        this.opened.set(null);
      }
    });
    effect(() => {
      if (this.live.offline() && this.opened()?.settings === null) {
        untracked(() => void this.closeSettings('widget.settings.unavailable'));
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

  /** Turns at once; the settings come in whenever they are there. */
  protected async openSettings(i: number): Promise<void> {
    if (this.opened() !== null || this.returning()) {
      return;
    }
    const { id, widget } = this.entries()[i]!;
    const frame = this.frames()[i]!;
    const nr = ++this.openings;
    frame.notify(null);
    this.render({
      nr,
      id,
      settings: null,
      needed: null,
      fitted: false,
      side: 'turning',
      closing: false,
      saving: false,
    });
    const turned = frame.turn('back');
    void this.loadSettings(nr, widget);
    const settle = await turned;
    if (this.isOpen(nr)) {
      this.change({ side: 'back' });
      settle();
      frame.takeFocus();
    }
  }

  private async loadSettings(nr: number, { module, widget }: ResolvedWidget): Promise<void> {
    const settings = await this.widgetSettings.load(module, widget);
    if (!this.isOpen(nr)) {
      return;
    }
    if (settings === null || !usable(settings)) {
      return this.closeSettings('widget.settings.unavailable');
    }
    this.change({ settings });
  }

  /** Turns back, the exact reverse of opening, also from halfway there. */
  private async closeSettings(notice: TranslationKey | null = null): Promise<void> {
    const opened = this.opened();
    const frame = this.frames()[this.openIndex()];
    if (opened === null || opened.closing || frame === undefined) {
      return; // closing already, or the widget has gone meanwhile
    }
    frame.notify(notice);
    this.change({ side: 'turning', closing: true });
    const settle = await frame.turn('front');
    if (this.opened()?.nr === opened.nr) {
      this.render(null);
    }
    settle();
    frame.takeFocus();
  }

  protected async finishSettings(values: SettingValues | null): Promise<void> {
    const opened = this.opened();
    const entry = this.entries()[this.openIndex()];
    if (opened?.side !== 'back' || opened.saving || entry === undefined) {
      return;
    }
    if (values === null) {
      return this.closeSettings();
    }
    if (this.live.offline()) {
      return this.closeSettings('widget.settings.unsaved');
    }
    const { module, widget } = entry.widget;
    const frame = this.frames()[this.openIndex()]!;
    this.change({ saving: true });
    const saved = await this.widgetSettings.save(module, widget, values);
    if (saved) {
      frame.expect(values, this.widgetSettings.caughtUp());
    }
    if (this.isOpen(opened.nr)) {
      await this.closeSettings(saved ? null : 'widget.settings.unsaved');
    }
  }

  /** Settings that come in, or other choices, need more or less room. */
  protected fitSettings(needed: number): void {
    this.change({ needed, fitted: this.opened()?.settings != null });
  }

  /** Not closed or closing, nor opened anew. */
  private isOpen(nr: number): boolean {
    const opened = this.opened();
    return opened?.nr === nr && !opened.closing;
  }

  private change(change: Partial<Opened>): void {
    const opened = this.opened();
    if (opened !== null) {
      this.render({ ...opened, ...change });
    }
  }

  /** Draws it now: what turns or grows starts from what is on screen. */
  private render(opened: Opened | null): void {
    this.opened.set(opened);
    this.changes.detectChanges();
  }

  /** How far widget `i` has moved to make room. */
  protected shift(i: number): string | null {
    const open = this.open();
    return open && `translateY(${i <= open.i ? -open.up : open.grow - open.up}px)`;
  }

  private async startOver(): Promise<void> {
    if (this.opened()?.saving === false) {
      await this.closeSettings();
    }
    this.returnToTop();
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
