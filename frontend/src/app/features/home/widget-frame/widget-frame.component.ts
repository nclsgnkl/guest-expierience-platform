import {
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { Router } from '@angular/router';
import { NgIcon } from '@ng-icons/core';

import { PropertyContentService } from '../../../core/content/property-content.service';
import type { ResolvedMenuItem, ResolvedWidget } from '../../../core/content/property.model';
import { GuestLiveService, type LiveSession } from '../../../core/guest/guest-live.service';
import { contentKey } from '../../../core/guest/module-data.store';
import { TranslationService } from '../../../core/i18n/translation.service';
import {
  LIVE_WAITING,
  type LiveSource,
  type WidgetDefinition,
} from '../../../core/modules/module-api';
import { ModuleViewComponent } from '../../module-view/module-view.component';

/** Below this height, in rem, symbol and text of a message stand side by side. */
const LOW_REM = 11;

/**
 * What every widget has in common: surface, title, the way into its section and
 * to its settings, and the live data for what its module draws inside. The
 * content is no touch target. Its settings side goes beside `widget__front`.
 */
@Component({
  selector: 'app-widget-frame',
  imports: [ModuleViewComponent, NgIcon],
  templateUrl: './widget-frame.component.html',
  styleUrl: './widget-frame.component.css',
  host: { '[attr.data-partial]': 'partial() ? "" : null' },
})
export class WidgetFrameComponent {
  /** The same one for the lifetime of this component, as are its section and definition. */
  readonly widget = input.required<ResolvedWidget>();
  readonly section = input.required<ResolvedMenuItem>();
  readonly definition = input.required<WidgetDefinition>();
  /** How much of it the column's lower edge cuts off, in px: it fades out above that. */
  readonly cut = input(0);
  /** Not all of it can be seen: its own list does not scroll then (`WidgetListDirective`). */
  readonly partial = input(false);
  /** It has something to set. */
  readonly settings = input(false);
  readonly settingsOpened = output<void>();

  private readonly content = inject(PropertyContentService);
  private readonly liveService = inject(GuestLiveService);
  private readonly router = inject(Router);
  protected readonly t = inject(TranslationService).t;
  protected readonly offline = this.liveService.offline;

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

  /** What the live data belongs to, `null` without any: a string, so that a poll changes nothing. */
  private readonly contentVersion = computed(() => {
    const { id, module } = this.section();
    return module !== null && this.view().live ? contentKey(this.content.moduleContent(id)) : null;
  });

  private readonly session = signal<{ version: string; session: LiveSession } | null>(null);

  protected readonly live = computed(() => {
    const open = this.session();
    return open !== null && open.version === this.contentVersion()
      ? open.session.state()
      : LIVE_WAITING;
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
  }

  protected jump(): void {
    const { route } = this.section();
    void this.router.navigateByUrl(route === '' ? '/' : route);
  }
}

/** One that throws, although it must not, does no harm to Home. */
function guarded(source: LiveSource): LiveSource {
  const attempt = <T>(work: () => T, otherwise: T): T => {
    try {
      return work();
    } catch {
      return otherwise;
    }
  };
  const pending = (data: unknown) => source.pending?.(data) === true;
  return {
    parse: (data) => attempt(() => source.parse(data), null),
    pending: (data) => attempt(() => pending(data), false),
    ready: (data) => attempt(() => source.ready?.(data) ?? !pending(data), false),
  };
}
