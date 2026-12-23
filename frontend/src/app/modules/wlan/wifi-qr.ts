import qrcode from 'qrcode-generator';

import type { WlanNetwork } from './wlan.definition';

/** The margin scanners need around the symbol, in modules. */
const QUIET_ZONE = 4;

const escape = (value: string) => value.replace(/[\\;,:"]/g, '\\$&');

/**
 * The `WIFI:` text phone cameras understand. A hex-looking password is not put
 * in quotes: WPA reads hex as a raw key only at 64 characters, more than we
 * allow, and some cameras would take the quotes as part of the password.
 */
export function wifiPayload({ ssid, security, password, hidden }: WlanNetwork): string {
  const type = security === 'OPEN' ? 'nopass' : 'WPA';
  const key = password === null ? '' : `P:${escape(password)};`;
  return `WIFI:T:${type};S:${escape(ssid)};${key}${hidden ? 'H:true;' : ''};`;
}

export interface QrSymbol {
  /** Edge length in modules, quiet zone included. */
  readonly size: number;
  /** SVG path of the dark modules. */
  readonly path: string;
}

export function qrSymbol(text: string): QrSymbol {
  const qr = qrcode(0, 'M');
  // The library keeps one byte per character (umlauts would be mangled), so it
  // is handed the UTF-8 bytes as characters.
  qr.addData(String.fromCharCode(...new TextEncoder().encode(text)), 'Byte');
  qr.make();

  const modules = qr.getModuleCount();
  let path = '';
  for (let y = 0; y < modules; y++) {
    for (let x = 0; x < modules; x++) {
      if (qr.isDark(y, x)) {
        path += `M${x + QUIET_ZONE} ${y + QUIET_ZONE}h1v1h-1z`;
      }
    }
  }
  return { size: modules + 2 * QUIET_ZONE, path };
}
