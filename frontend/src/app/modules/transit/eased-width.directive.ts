import { Directive, ElementRef, afterRenderEffect, inject, input } from '@angular/core';

function milliseconds(time: string): number {
  const value = parseFloat(time) || 0;
  return time.trim().endsWith('ms') ? value : value * 1000;
}

/**
 * Eases the element from its old width to its new one when what it says
 * changes. CSS alone cannot transition a width that follows the content.
 */
@Directive({ selector: '[appEasedWidth]' })
export class EasedWidthDirective {
  /** Changes with the content. */
  readonly appEasedWidth = input.required<string>();

  constructor() {
    const element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    let width: number | null = null;
    let running: Animation | undefined;

    afterRenderEffect(() => {
      this.appEasedWidth();
      // an interrupted change starts from where it is
      const from = running?.playState === 'running' ? element.offsetWidth : width;
      running?.cancel();
      width = element.offsetWidth;
      if (from === null || from === width || !element.animate) {
        return;
      }
      const style = getComputedStyle(element);
      // zero under reduced motion
      const duration = milliseconds(style.getPropertyValue('--motion-duration-medium'));
      if (duration > 0) {
        running = element.animate([{ width: `${from}px` }, { width: `${width}px` }], {
          duration,
          easing: style.getPropertyValue('--motion-ease-out').trim() || 'ease-out',
        });
      }
    });
  }
}
