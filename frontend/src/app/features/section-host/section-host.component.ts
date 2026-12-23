import { Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NgComponentOutlet } from '@angular/common';
import { ActivatedRoute } from '@angular/router';

import { PropertyContentService } from '../../core/content/property-content.service';
import type { ResolvedMenuItem } from '../../core/content/property.model';
import { GUEST_MODULES } from '../../core/modules/module-api';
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
 * module shares it.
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
  protected readonly module = computed(() => {
    const section = this.section();
    const definition = this.modules.find((module) => module.key === section?.id);
    return section?.module && definition
      ? { component: definition.component, content: section.module }
      : null;
  });
}
