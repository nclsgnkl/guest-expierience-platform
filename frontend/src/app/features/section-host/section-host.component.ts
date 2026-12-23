import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NgComponentOutlet } from '@angular/common';
import { ActivatedRoute } from '@angular/router';

import { PropertyContentService } from '../../core/content/property-content.service';
import type { ResolvedMenuItem } from '../../core/content/property.model';
import { GuestLiveService, type LiveSession } from '../../core/guest/guest-live.service';
import { GUEST_MODULES, LIVE_WAITING, type ModuleDefinition } from '../../core/modules/module-api';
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
 * as its screen is shown.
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

  private readonly session = signal<{ key: string; session: LiveSession } | null>(null);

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
    const live = open?.key === definition.key ? open.session.state() : LIVE_WAITING;
    return { component: definition.component, inputs: { content, live } };
  });

  constructor() {
    const liveService = inject(GuestLiveService);
    // `definition` keeps its identity across content polls: no restart for them
    effect((onCleanup) => {
      const definition = this.definition();
      if (!definition?.live) {
        return;
      }
      const { key, live } = definition;
      const session = untracked(() => liveService.open(key, live));
      this.session.set({ key, session });
      onCleanup(() => session.close());
    });
  }
}
