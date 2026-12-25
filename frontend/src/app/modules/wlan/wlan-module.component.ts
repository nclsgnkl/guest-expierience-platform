import { Component, computed, input } from '@angular/core';

import { qrSymbol } from '../../core/modules/qr-symbol';
import { wifiPayload } from './wifi-qr';
import type { WlanScreen } from './wlan.definition';

/**
 * The `wlan` module's screen (`docs/design/screens-inhouse/wlan.md`): the
 * credentials to type and the QR code to scan instead, drawn on the kiosk.
 */
@Component({
  selector: 'app-wlan-module',
  templateUrl: './wlan-module.component.html',
  styleUrl: './wlan-module.component.css',
})
export class WlanModuleComponent {
  readonly content = input.required<WlanScreen>();

  protected readonly qr = computed(() => qrSymbol(wifiPayload(this.content())));
}
