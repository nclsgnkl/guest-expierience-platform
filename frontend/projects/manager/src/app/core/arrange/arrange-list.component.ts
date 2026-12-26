import { LiveAnnouncer } from '@angular/cdk/a11y';
import {
  CdkDragDrop,
  CdkDragSortEvent,
  DragDropModule,
  moveItemInArray,
} from '@angular/cdk/drag-drop';
import { NgTemplateOutlet } from '@angular/common';
import {
  Component,
  DOCUMENT,
  Injector,
  TemplateRef,
  afterNextRender,
  computed,
  contentChild,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { NgIcon } from '@ng-icons/core';

import { TextService } from '../i18n/text.service';

export interface ArrangeNote {
  readonly text: string;
  /** Something that keeps somebody from what they want to do; read out when it appears. */
  readonly warning?: boolean;
  readonly links?: readonly { text: string; path: string; fragment?: string }[];
}

export interface ArrangeItem {
  readonly key: string;
  readonly icon?: string;
  readonly name: string;
  /** Without it there is no switch. What is off has no place in the order: the others move past it. */
  readonly on?: boolean;
  /** The switch cannot be used. */
  readonly fixed?: boolean;
  /** The movable ones stand together: nothing moves beyond them. */
  readonly movable: boolean;
  readonly notes: readonly ArrangeNote[];
  readonly action?: string;
  readonly removable?: boolean;
}

/**
 * What guests see in an order, to be switched on and off or removed, and sorted: by dragging the
 * handle, or with the arrow keys on it. An `ng-template` inside of it takes the place of the name
 * and the notes and gets the item. Only the handle can be dragged, so that the page still scrolls under
 * a finger everywhere else.
 */
@Component({
  selector: 'app-arrange-list',
  imports: [DragDropModule, NgIcon, NgTemplateOutlet, RouterLink],
  templateUrl: './arrange-list.component.html',
  styleUrl: './arrange-list.component.css',
})
export class ArrangeListComponent {
  private readonly document = inject(DOCUMENT);
  private readonly injector = inject(Injector);
  private readonly announcer = inject(LiveAnnouncer);
  protected readonly t = inject(TextService).t;

  /** For the ids of its parts. */
  readonly name = input.required<string>();
  readonly label = input.required<string>();
  readonly items = input.required<readonly ArrangeItem[]>();
  /** After which item a line stands, for the keys in an order; it moves along while somebody drags. */
  readonly lineAfter = input<(keys: readonly string[]) => string | undefined>(() => undefined);
  readonly line = input('');

  /** All keys in their new order. */
  readonly moved = output<string[]>();
  readonly switched = output<{ key: string; on: boolean }>();
  readonly acted = output<string>();
  readonly removed = output<string>();
  protected readonly body = contentChild<TemplateRef<{ $implicit: ArrangeItem }>>(TemplateRef);

  private readonly keys = computed(() => this.items().map(({ key }) => key));
  /** In the order that guests get. */
  protected readonly places = computed(() => this.placed(this.keys()));
  /** Where what somebody drags would go. */
  private readonly dragged = signal<string[] | undefined>(undefined);
  protected readonly lineKey = computed(() => this.lineAfter()(this.dragged() ?? this.keys()));
  /** Of the item that is being dragged; its place stays free as high. */
  protected readonly height = signal(0);

  protected readonly mayStandAt = (index: number): boolean => {
    const item = this.items()[index];
    return item?.movable === true || item?.on === false;
  };

  protected begin(row: HTMLElement): void {
    this.height.set(row.offsetHeight);
    this.dragged.set(this.keys());
  }

  protected sort({ previousIndex, currentIndex }: CdkDragSortEvent): void {
    const keys = [...this.dragged()!];
    moveItemInArray(keys, previousIndex, currentIndex);
    this.dragged.set(keys);
  }

  protected drop({ previousIndex, currentIndex }: CdkDragDrop<unknown>): void {
    this.dragged.set(undefined);
    this.move(previousIndex, currentIndex);
  }

  protected step(event: Event, index: number, by: number): void {
    event.preventDefault();
    const items = this.items();
    let next = index + by;
    while (items[next]?.on === false) {
      next += by;
    }
    if (items[next]?.movable) {
      const { key } = items[index]!;
      this.move(index, next);
      this.focus(`${this.name()}-${key}-handle`);
    }
  }

  protected switch({ key, on }: ArrangeItem): void {
    this.switched.emit({ key, on: !on });
    this.focus(`${this.name()}-${key}-switch`);
  }

  protected remove(index: number): void {
    const { key, name } = this.items()[index]!;
    const next = this.items()[index + 1] ?? this.items()[index - 1];
    this.removed.emit(key);
    if (next) {
      this.focus(`${this.name()}-${next.key}-handle`);
    }
    void this.announcer.announce(this.t('arrange.removed', { name }));
  }

  private move(from: number, to: number): void {
    const { key, name } = this.items()[from]!;
    const keys = [...this.keys()];
    moveItemInArray(keys, from, to);
    const places = this.placed(keys);
    const position = places.indexOf(key);
    if (position === this.places().indexOf(key)) {
      return;
    }
    this.moved.emit(keys);
    void this.announcer.announce(
      this.t('arrange.moved', { name, position: position + 1, count: places.length }),
    );
  }

  private placed(keys: readonly string[]): string[] {
    const off = new Set(
      this.items()
        .filter(({ on }) => on === false)
        .map(({ key }) => key),
    );
    return keys.filter((key) => !off.has(key));
  }

  /** The browser forgets the focus of what changes its place. */
  private focus(id: string): void {
    afterNextRender(() => this.document.getElementById(id)?.focus(), { injector: this.injector });
  }
}
