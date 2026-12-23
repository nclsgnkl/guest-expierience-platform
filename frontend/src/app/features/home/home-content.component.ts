import { Component, computed, inject } from '@angular/core';

import { PropertyContentService } from '../../core/content/property-content.service';
import { ActionCardComponent } from './action-card/action-card.component';
import { HeadingBlockComponent } from './heading-block/heading-block.component';
import { HeroArtworkComponent } from './hero-artwork/hero-artwork.component';
import { WidgetColumnComponent } from './widget-column/widget-column.component';

/**
 * Home (docs/design/screens/home.md, docs/design/screens-inhouse/module-system.md
 * -> Home layout): heading, cards and artwork, and the widget column. Rendered
 * only while there is a guest's content.
 */
@Component({
  selector: 'app-home-content',
  imports: [
    ActionCardComponent,
    HeadingBlockComponent,
    HeroArtworkComponent,
    WidgetColumnComponent,
  ],
  templateUrl: './home-content.component.html',
  styleUrl: './home-content.component.css',
})
export class HomeContentComponent {
  private readonly content = inject(PropertyContentService);

  protected readonly home = computed(() => this.content.property().home);
}
