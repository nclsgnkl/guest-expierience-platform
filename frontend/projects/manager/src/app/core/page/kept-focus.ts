import { DOCUMENT, Injectable, afterEveryRender, inject } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { mergeMap } from 'rxjs';

/**
 * Where a control disappears that was just used, like "Entfernen" of an image, the browser
 * forgets where the keyboard was and a screen reader falls silent. The focus goes to what
 * surrounded the control then, and back to one that was only switched off for a moment. Code
 * that knows a better place focuses that itself.
 */
@Injectable({ providedIn: 'root' })
export class KeptFocus {
  private readonly document = inject(DOCUMENT);
  /** The control focused last, and outwards all that surrounds it: in the page and in what lies over it. */
  private inPage: readonly HTMLElement[] = [];
  private inOverlay: readonly HTMLElement[] = [];

  constructor() {
    this.document.addEventListener('focusin', ({ target }) => this.remember(target as HTMLElement));
    // whoever points somewhere means to leave
    this.document.addEventListener('pointerdown', () => this.forget(), { capture: true });
    afterEveryRender({ read: () => this.keep() });
    inject(MatDialog)
      .afterOpened.pipe(mergeMap((dialog) => dialog.afterClosed()))
      .subscribe(() => setTimeout(() => this.keep()));
  }

  private remember(control: HTMLElement): void {
    const path: HTMLElement[] = [];
    for (let at: HTMLElement | null = control; at; at = at.parentElement) {
      path.push(at);
    }
    const isOver = path.some(({ classList }) => classList.contains('cdk-overlay-pane'));
    this.inOverlay = isOver ? path : [];
    this.inPage = isOver ? this.inPage : path;
  }

  private forget(): void {
    this.inOverlay = [];
    this.inPage = [];
  }

  private keep(): void {
    const { activeElement, body } = this.document;
    if (!this.document.hasFocus() || (activeElement !== body && !isOff(activeElement))) {
      return;
    }
    const isThere = this.inOverlay.some(
      (element) => element.isConnected && element.classList.contains('cdk-overlay-pane'),
    );
    const [control, ...around] = isThere ? this.inOverlay : this.inPage;
    // one that is switched off gets its turn as soon as it is on again
    if (!control || isOff(control)) {
      return;
    }
    if (control.isConnected) {
      control.focus();
      return;
    }
    for (const element of around) {
      if (element === body || (element.isConnected && this.lend(element))) {
        return;
      }
    }
  }

  /** Only for this once: nothing else about the element changes. */
  private lend(element: HTMLElement): boolean {
    if (!element.hasAttribute('tabindex')) {
      element.tabIndex = -1;
      element.style.outline = 'none';
      element.addEventListener(
        'blur',
        () => {
          element.removeAttribute('tabindex');
          element.style.outline = '';
        },
        { once: true },
      );
    }
    element.focus({ preventScroll: true });
    return this.document.activeElement === element;
  }
}

function isOff(element: Element | null): boolean {
  return !!element?.isConnected && element.matches(':disabled');
}
