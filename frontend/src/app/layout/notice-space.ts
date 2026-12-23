import { DestroyRef, Directive, ElementRef, Injectable, inject, signal } from '@angular/core';

/** The room the pill or banner takes below the status bar; Home's widget column starts under it. */
@Injectable({ providedIn: 'root' })
export class NoticeSpaceService {
  private readonly _height = signal<number | null>(null);
  /** In px; `null` while there is neither. */
  readonly height = this._height.asReadonly();
  private notice: NoticeDirective | null = null;

  measured(notice: NoticeDirective, height: number): void {
    this.notice = notice;
    this._height.set(height);
  }

  /** The banner may have taken the pill's place already. */
  gone(notice: NoticeDirective): void {
    if (this.notice === notice) {
      this.notice = null;
      this._height.set(null);
    }
  }
}

/** On the pill and the banner themselves. */
@Directive({ selector: '[appNotice]' })
export class NoticeDirective {
  constructor() {
    const element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    const space = inject(NoticeSpaceService);
    const observer = new ResizeObserver(() => space.measured(this, element.offsetHeight));
    observer.observe(element);
    inject(DestroyRef).onDestroy(() => {
      observer.disconnect();
      space.gone(this);
    });
  }
}
