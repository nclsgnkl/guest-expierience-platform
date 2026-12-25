import type { WlanNetwork } from './wlan.definition';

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
