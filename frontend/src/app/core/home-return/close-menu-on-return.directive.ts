import { CdkMenuTrigger } from '@angular/cdk/menu';
import { Directive, effect, inject, untracked } from '@angular/core';

import { HomeReturnService } from './home-return.service';

/** Closes a menu once nobody has touched the kiosk for a while: none lies over Home. */
@Directive({ selector: '[cdkMenuTriggerFor]' })
export class CloseMenuOnReturnDirective {
  constructor() {
    const trigger = inject(CdkMenuTrigger, { self: true });
    const { timeouts } = inject(HomeReturnService);
    const before = untracked(timeouts);
    effect(() => {
      if (timeouts() !== before) {
        untracked(() => trigger.close());
      }
    });
  }
}
