import { Component, inject } from '@angular/core';

import { TextService } from '../core/i18n/text.service';

/** Empty until there is a login: everything it will show needs one. */
@Component({
  selector: 'app-start',
  template: `<h1>{{ t('nav.overview') }}</h1>`,
})
export class StartComponent {
  protected readonly t = inject(TextService).t;
}
