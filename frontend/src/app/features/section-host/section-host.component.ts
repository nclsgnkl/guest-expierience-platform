import { Location } from '@angular/common';
import {
  Component,
  computed,
  effect,
  inject,
  linkedSignal,
  signal,
  untracked,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { NgIcon } from '@ng-icons/core';
import { map } from 'rxjs';

import { PropertyContentService } from '../../core/content/property-content.service';
import type { ResolvedMenuItem } from '../../core/content/property.model';
import { GuestLiveService, type LiveSession } from '../../core/guest/guest-live.service';
import { contentKey } from '../../core/guest/module-data.store';
import { HomeReturnService } from '../../core/home-return/home-return.service';
import { TranslationService } from '../../core/i18n/translation.service';
import { jumpOf } from '../../core/modules/jump';
import {
  GUEST_MODULES,
  LIVE_WAITING,
  sameQuery,
  type LiveNarrow,
  type LiveQuery,
  type ModuleDefinition,
} from '../../core/modules/module-api';
import { itemForRoute } from '../../layout/sidebar/menu-split';
import { ModuleViewComponent } from '../module-view/module-view.component';
import { SectionPlaceholderComponent } from '../section-placeholder/section-placeholder.component';

/**
 * The component behind every catalogue section route: it resolves the section
 * from the URL with `itemForRoute()`, like the sidebar does — reactively, since
 * the router reuses this instance when only `:sectionKey` changes.
 *
 * Two arms: a section with module content shows its title and the view of the
 * module named like it (`ModuleViewComponent`); everything else (nothing to
 * show, or a route the menu does not claim) is the placeholder. The `<h1>`
 * lives here because every module shares it. A module with live data also gets `live`, fetched as long
 * as its screen is shown and afresh when its content changes, and `narrow`,
 * whose query lasts until the section is left. What a jump brought along goes to
 * the module as `params`, for this visit only; after one from another section
 * there is a way back, on the placeholder too. One that `staysOpen` holds back
 * the return to Home while it is shown.
 */
@Component({
  selector: 'app-section-host',
  imports: [ModuleViewComponent, NgIcon, SectionPlaceholderComponent],
  templateUrl: './section-host.component.html',
  styleUrl: './section-host.component.css',
})
export class SectionHostComponent {
  private readonly modules = inject(GUEST_MODULES);
  private readonly route = inject(ActivatedRoute);
  private readonly content = inject(PropertyContentService);
  private readonly liveService = inject(GuestLiveService);

  private readonly router = inject(Router);
  private readonly location = inject(Location);
  protected readonly t = inject(TranslationService).t;

  /**
   * How it was opened: `url` as `'/info'`, and `'/'` for Home's empty path — the
   * shape `route` carries; `jump` when a widget or another section led here.
   */
  private readonly visit = toSignal(
    this.route.url.pipe(
      map((path) => ({
        url: '/' + path.map((segment) => segment.path).join('/'),
        jump: jumpOf(this.router.currentNavigation()),
      })),
    ),
    { initialValue: { url: '/', jump: null } },
  );

  private readonly section = computed<ResolvedMenuItem | null>(() => {
    const { url } = this.visit();
    const property = this.content.property();
    return itemForRoute([...property.menuItems, property.settings], url);
  });

  protected readonly label = computed<string | null>(() => this.section()?.label ?? null);

  /** The module whose screen is shown, or `null`: the placeholder. */
  private readonly definition = computed<ModuleDefinition | null>(() => {
    const section = this.section();
    if (!section?.module) {
      return null;
    }
    return this.modules.find((module) => module.key === section.id) ?? null;
  });

  /** Only for the guest who made it. */
  private readonly jump = computed(() => {
    const { jump } = this.visit();
    return jump?.epoch === this.liveService.epoch() ? jump : null;
  });

  /** After a jump from another section, not from a widget. */
  protected readonly canGoBack = computed(() => (this.jump()?.from ?? null) !== null);
  private leaving: object | null = null;

  private readonly params = computed(() => {
    const params = this.jump()?.params ?? null;
    if (params === null) {
      return null;
    }
    try {
      return this.definition()?.parseParams?.(params) ?? null;
    } catch {
      return null; // opens as usual
    }
  });

  /** A string, so that a content poll that changed nothing leaves the session alone. */
  private readonly contentVersion = computed(() => {
    const definition = this.definition();
    return definition?.live ? contentKey(this.content.moduleContent(definition.key)) : '';
  });

  private readonly session = signal<{ version: string; session: LiveSession } | null>(null);

  private readonly query = linkedSignal<string, LiveQuery>({
    source: () => `${this.definition()?.key}:${this.liveService.epoch()}`,
    computation: () => ({}),
    equal: sameQuery,
  });
  protected readonly narrow: LiveNarrow = (query) => this.query.set(query);

  /** None or one: a list, so that every section, and every guest, gets a view of its own. */
  protected readonly views = computed(() => {
    const definition = this.definition();
    if (!definition) {
      return [];
    }
    const open = this.session();
    // the content names the module too: another one's data never matches
    const live =
      open?.version === `${definition.key}:${this.contentVersion()}`
        ? open.session.state()
        : LIVE_WAITING;
    const id = `${definition.key}:${this.liveService.epoch()}`;
    return [{ id, definition, content: this.section()!.module!, live, params: this.params() }];
  });

  constructor() {
    // neither dependency changes on a content poll that changed nothing
    effect((onCleanup) => {
      const definition = this.definition();
      const content = this.contentVersion();
      if (!definition?.live) {
        return;
      }
      const { key, live } = definition;
      const session = untracked(() => this.liveService.open(key, live, content, this.query()));
      this.session.set({ version: `${key}:${content}`, session });
      onCleanup(() => session.close());
    });
    effect(() => {
      const query = this.query();
      this.session()?.session.narrow(query);
    });
    const homeReturn = inject(HomeReturnService);
    effect((onCleanup) => {
      if (this.definition()?.staysOpen) {
        onCleanup(homeReturn.hold());
      }
    });
  }

  /** Once per visit: a second tap must not go back twice. */
  protected goBack(): void {
    const visit = this.visit();
    if (this.leaving !== visit) {
      this.leaving = visit;
      this.location.back();
    }
  }
}
