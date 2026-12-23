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
import { NgComponentOutlet } from '@angular/common';
import { ActivatedRoute } from '@angular/router';

import { PropertyContentService } from '../../core/content/property-content.service';
import type { ResolvedMenuItem } from '../../core/content/property.model';
import { GuestLiveService, type LiveSession } from '../../core/guest/guest-live.service';
import {
  GUEST_MODULES,
  LIVE_WAITING,
  sameQuery,
  type LiveNarrow,
  type LiveQuery,
  type ModuleDefinition,
} from '../../core/modules/module-api';
import { itemForRoute } from '../../layout/sidebar/menu-split';
import { SectionPlaceholderComponent } from '../section-placeholder/section-placeholder.component';

/**
 * The component behind every catalogue section route: it resolves the section
 * from the URL with `itemForRoute()`, like the sidebar does — reactively, since
 * the router reuses this instance when only `:sectionKey` changes.
 *
 * Two arms: a section with module content shows its title and the screen of the
 * module named like it; everything else (nothing to show, or a route the menu
 * does not claim) is the placeholder. The `<h1>` lives here because every
 * module shares it. A module with live data also gets `live`, fetched as long
 * as its screen is shown and afresh when its content changes, and `narrow`,
 * whose query lasts until the section is left.
 */
@Component({
  selector: 'app-section-host',
  imports: [NgComponentOutlet, SectionPlaceholderComponent],
  templateUrl: './section-host.component.html',
  styleUrl: './section-host.component.css',
})
export class SectionHostComponent {
  private readonly modules = inject(GUEST_MODULES);
  private readonly route = inject(ActivatedRoute);
  private readonly content = inject(PropertyContentService);

  /** `'/info'`, and `'/'` for Home's empty path — the shape `route` carries. */
  private readonly path = toSignal(this.route.url, { initialValue: [] });

  private readonly section = computed<ResolvedMenuItem | null>(() => {
    const url =
      '/' +
      this.path()
        .map((segment) => segment.path)
        .join('/');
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

  /** A string, so that a content poll that changed nothing leaves the session alone. */
  private readonly contentVersion = computed(() => {
    const definition = this.definition();
    return definition?.live ? JSON.stringify(this.content.moduleContent(definition.key)) : '';
  });

  private readonly session = signal<{ version: string; session: LiveSession } | null>(null);

  private readonly query = linkedSignal<string | undefined, LiveQuery>({
    source: () => this.definition()?.key,
    computation: () => ({}),
    equal: sameQuery,
  });
  private readonly narrow: LiveNarrow = (query) => this.query.set(query);

  protected readonly module = computed(() => {
    const definition = this.definition();
    if (!definition) {
      return null;
    }
    const content = this.section()!.module;
    if (!definition.live) {
      return { component: definition.component, inputs: { content } };
    }
    const open = this.session();
    // the content names the module too: another one's data never matches
    const live =
      open?.version === `${definition.key}:${this.contentVersion()}`
        ? open.session.state()
        : LIVE_WAITING;
    return { component: definition.component, inputs: { content, live, narrow: this.narrow } };
  });

  constructor() {
    const liveService = inject(GuestLiveService);
    // neither dependency changes on a content poll that changed nothing
    effect((onCleanup) => {
      const definition = this.definition();
      const content = this.contentVersion();
      if (!definition?.live) {
        return;
      }
      const { key, live } = definition;
      const session = untracked(() => liveService.open(key, live, content, this.query()));
      this.session.set({ version: `${key}:${content}`, session });
      onCleanup(() => session.close());
    });
    effect(() => {
      const query = this.query();
      this.session()?.session.narrow(query);
    });
  }
}
