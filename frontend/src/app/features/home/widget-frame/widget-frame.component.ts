import {
  Component,
  ElementRef,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { Router } from '@angular/router';
import { NgIcon } from '@ng-icons/core';

import { PropertyContentService } from '../../../core/content/property-content.service';
import type { ResolvedMenuItem, ResolvedWidget } from '../../../core/content/property.model';
import type { SettingValues, WidgetSettings } from '../../../core/content/widget-settings';
import { GuestLiveService, type LiveSession } from '../../../core/guest/guest-live.service';
import { widgetContentKey } from '../../../core/guest/module-data.store';
import type { TranslationKey } from '../../../core/i18n/translation.model';
import { TranslationService } from '../../../core/i18n/translation.service';
import { jumpWith } from '../../../core/modules/jump';
import {
  LIVE_WAITING,
  type LiveSource,
  type LiveState,
  type WidgetDefinition,
} from '../../../core/modules/module-api';
import { flip } from '../../../core/modules/motion';
import { inPreview } from '../../../core/preview/preview';
import { ModuleViewComponent } from '../../module-view/module-view.component';
import { WidgetSettingsComponent } from '../widget-settings/widget-settings.component';

/** Below this height, in rem, symbol and text of a message stand side by side. */
const LOW_REM = 11;

/** How long a notice covers the bottom of a widget. */
export const NOTICE_MS = 6_000;

/** The settings of a widget while they are open. */
export interface OpenSettings {
  /** `null` while they load. */
  readonly settings: WidgetSettings | null;
  /** `turning` either way: then both sides are there. */
  readonly side: 'turning' | 'back';
  readonly saving: boolean;
  /** How much higher the widget is than otherwise, in px. */
  readonly grow: number;
  /** The settings need more than that. */
  readonly long: boolean;
}

/**
 * What every widget has in common: surface, title, the way into its section and
 * to its settings, and the live data for what its module draws inside. The
 * content is no touch target. On its back are its settings; when it turns is up
 * to the column.
 */
@Component({
  selector: 'app-widget-frame',
  imports: [ModuleViewComponent, NgIcon, WidgetSettingsComponent],
  templateUrl: './widget-frame.component.html',
  styleUrl: './widget-frame.component.css',
  host: { '[attr.data-partial]': 'partial() ? "" : null' },
})
export class WidgetFrameComponent {
  /** The same widget for the lifetime of this component, as are its section and definition. */
  readonly widget = input.required<ResolvedWidget>();
  readonly section = input.required<ResolvedMenuItem>();
  readonly definition = input.required<WidgetDefinition>();
  /** How much of it the column's lower edge cuts off, in px: it fades out above that. */
  readonly cut = input(0);
  /** Not all of it can be seen: its own list does not scroll then (`WidgetListDirective`). */
  readonly partial = input(false);
  readonly open = input<OpenSettings | null>(null);
  readonly settingsOpened = output<void>();
  /** The new values, or `null` when nothing was changed. */
  readonly settingsDone = output<SettingValues | null>();
  readonly settingsResized = output<number>();

  private readonly content = inject(PropertyContentService);
  private readonly liveService = inject(GuestLiveService);
  private readonly router = inject(Router);
  protected readonly t = inject(TranslationService).t;
  protected readonly offline = this.liveService.offline;
  /** In the manager's preview the settings can be seen, but they are the guest's. */
  protected readonly locked = computed(() => this.offline() || inPreview());

  protected readonly low = computed(() => this.definition().height < LOW_REM);

  protected readonly view = computed(() => {
    const { component, live } = this.definition();
    return { component, live: live && guarded(live) };
  });

  protected readonly fade = computed(() => {
    const cut = this.cut();
    return cut > 0
      ? `linear-gradient(to top, transparent ${cut}px, #000 calc(${cut}px + 3rem))`
      : null;
  });

  private readonly card = viewChild.required<ElementRef<HTMLElement>>('card');
  private readonly settingsButton = viewChild<ElementRef<HTMLElement>>('settingsButton');
  private readonly settingsSide = viewChild(WidgetSettingsComponent, {
    read: ElementRef<HTMLElement>,
  });
  private turning: Animation | null = null;

  private readonly _notice = signal<TranslationKey | null>(null);
  protected readonly notice = this._notice.asReadonly();

  /** For screen readers, in a place that is never inert. */
  protected readonly status = computed(() => {
    const open = this.open();
    return open?.side === 'back' && open.settings === null ? 'module.loading' : this.notice();
  });

  /** What the live data belongs to, `null` without any: a string, so that a poll changes nothing. */
  private readonly contentVersion = computed(() => {
    const { id, module } = this.section();
    return module !== null && this.view().live
      ? widgetContentKey(this.content.moduleContent(id), this.widget().settingsVersion)
      : null;
  });

  private readonly session = signal<{ version: string; session: LiveSession } | null>(null);

  /** Just saved, with the version before: until there is data for it, none is shown. */
  private readonly saved = signal<{ version: string | null; values: SettingValues } | null>(null);

  protected readonly live = computed<LiveState>(() => {
    const open = this.session();
    const version = this.contentVersion();
    const saved = this.saved();
    const state =
      open?.version === version && saved?.version !== version ? open.session.state() : LIVE_WAITING;
    return saved !== null && state.data === null ? { ...state, chosen: saved.values } : state;
  });

  constructor() {
    effect((onCleanup) => {
      const version = this.contentVersion();
      const { live } = this.view();
      if (version === null || !live) {
        return;
      }
      const { module, widget } = untracked(this.widget);
      const session = untracked(() => this.liveService.openWidget(module, widget, live, version));
      this.session.set({ version, session });
      onCleanup(() => session.close());
    });
    effect(() => {
      if (this.live().data !== null) {
        this.saved.set(null);
      }
    });
    effect((onCleanup) => {
      if (this._notice() !== null) {
        const timer = setTimeout(() => this._notice.set(null), NOTICE_MS);
        onCleanup(() => clearTimeout(timer));
      }
    });
  }

  /** Says for a moment at the bottom of the front what went wrong. */
  notify(text: TranslationKey | null): void {
    this._notice.set(text);
  }

  /** To the side that is up now, unless it is elsewhere on the page. */
  takeFocus(): void {
    const side = this.settingsSide() ?? this.settingsButton();
    const { activeElement, body } = document;
    if (activeElement === body || this.card().nativeElement.contains(activeElement)) {
      side?.nativeElement.focus({ preventScroll: true });
    }
  }

  /**
   * Turns by 180°, at once under reduced motion; while it turns, back from where it
   * is. It stays as it ends up until the returned function is called: by then the
   * side has to be drawn without a turn.
   */
  async turn(to: 'front' | 'back'): Promise<() => void> {
    if (this.turning !== null) {
      this.turning.reverse();
    } else {
      const card = this.card().nativeElement;
      const timing = flip(card);
      if (timing === null) {
        return () => undefined;
      }
      const turned = { transform: 'rotateY(180deg)' };
      const straight = { transform: 'rotateY(0deg)' };
      this.turning = card.animate(to === 'back' ? [straight, turned] : [turned, straight], {
        ...timing,
        fill: 'both',
      });
    }
    const animation = this.turning;
    await animation.finished;
    return () => {
      animation.cancel();
      this.turning = null;
    };
  }

  /** Waits for data for these values, unless the content does not catch up. */
  expect(values: SettingValues, caughtUp: Promise<void>): void {
    const saved = { version: untracked(this.contentVersion), values };
    this.saved.set(saved);
    void caughtUp.then(() => {
      if (this.contentVersion() === saved.version) {
        this.saved.set(null);
      }
    });
  }

  protected jump(): void {
    const { route } = this.section();
    const { data } = this.live();
    const params = data === null ? null : attempt(() => this.jumpParams(data), null);
    void this.router.navigateByUrl(
      route === '' ? '/' : route,
      jumpWith({ params, from: null, epoch: this.liveService.epoch() }),
    );
  }

  private jumpParams(data: unknown): object | null {
    return this.definition().jumpParams?.(data) ?? null;
  }
}

/** A module that throws, although it must not, does no harm to Home. */
function attempt<T>(work: () => T, otherwise: T): T {
  try {
    return work();
  } catch {
    return otherwise;
  }
}

function guarded(source: LiveSource): LiveSource {
  const pending = (data: unknown) => source.pending?.(data) === true;
  return {
    parse: (data) => attempt(() => source.parse(data), null),
    pending: (data) => attempt(() => pending(data), false),
    ready: (data) => attempt(() => source.ready?.(data) ?? !pending(data), false),
  };
}
