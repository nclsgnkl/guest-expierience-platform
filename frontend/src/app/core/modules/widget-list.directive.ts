import { Directive, ElementRef, afterEveryRender, inject } from '@angular/core';

/**
 * The list of a widget that scrolls in itself (`global.css` -> *widget-list*):
 * it gives way to the column and fades out at the bottom while more follows.
 */
@Directive({
  selector: '[appWidgetList]',
  host: { class: 'widget-list', '(scroll)': 'fade()' },
})
export class WidgetListDirective {
  private readonly list = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  constructor() {
    afterEveryRender({ read: () => this.fade() });
  }

  protected fade(): void {
    const { scrollHeight, scrollTop, clientHeight } = this.list;
    this.list.classList.toggle('widget-list--more', scrollHeight - scrollTop - clientHeight > 2);
  }
}
