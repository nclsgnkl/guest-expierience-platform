import { describe, expect, it } from 'vitest';

import { qrSymbol } from '../../core/modules/qr-symbol';
import { wifiPayload } from './wifi-qr';

const WPA = { ssid: 'Haus', security: 'WPA', password: 'geheim-1234', hidden: false } as const;

describe('wifiPayload', () => {
  it('describes a WPA network', () => {
    expect(wifiPayload(WPA)).toBe('WIFI:T:WPA;S:Haus;P:geheim-1234;;');
  });

  it('marks a hidden network', () => {
    expect(wifiPayload({ ...WPA, hidden: true })).toBe('WIFI:T:WPA;S:Haus;P:geheim-1234;H:true;;');
  });

  it('gives an open network no password field', () => {
    expect(wifiPayload({ ...WPA, security: 'OPEN', password: null })).toBe(
      'WIFI:T:nopass;S:Haus;;',
    );
  });

  it('escapes every separator, in name and password', () => {
    expect(wifiPayload({ ...WPA, ssid: 'a\\b;c,d:e"f', password: ';;::,,""\\' })).toBe(
      'WIFI:T:WPA;S:a\\\\b\\;c\\,d\\:e\\"f;P:\\;\\;\\:\\:\\,\\,\\"\\"\\\\;;',
    );
  });

  it('keeps spaces and umlauts, and does not quote a hex-looking password', () => {
    expect(wifiPayload({ ...WPA, ssid: ' Gäste  WLAN ', password: 'DEADBEEF01' })).toBe(
      'WIFI:T:WPA;S: Gäste  WLAN ;P:DEADBEEF01;;',
    );
  });
});

describe('the code of a network', () => {
  it('fits the longest possible credentials, every character escaped', () => {
    const payload = wifiPayload({
      ssid: ';'.repeat(32),
      security: 'WPA',
      password: ';'.repeat(63),
      hidden: true,
    });

    expect(() => qrSymbol(payload)).not.toThrow();
  });
});
