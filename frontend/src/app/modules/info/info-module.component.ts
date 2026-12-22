import { Component, input } from '@angular/core';

import type { InfoContent } from './info.definition';

/**
 * The `info` module's screen (`docs/design/screens-inhouse/info.md`): one glass
 * panel holding a `<dl>` of stacked label/value rows. The `<h1>` above it is
 * the section host's — a module never restates the name of its section.
 *
 * No empty state: the server delivers no module when there is no row. No
 * focusable element either; a kiosk's clipboard cannot reach the guest's phone.
 */
@Component({
  selector: 'app-info-module',
  templateUrl: './info-module.component.html',
  styleUrl: './info-module.component.css',
})
export class InfoModuleComponent {
  readonly content = input.required<InfoContent>();
}
