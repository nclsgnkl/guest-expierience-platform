import qrcode from 'qrcode-generator';
import { describe, expect, it } from 'vitest';

import { qrSymbol, wifiPayload } from './wifi-qr';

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

describe('qrSymbol', () => {
  /** The library's own symbol for bytes we encode here: what a UTF-8 symbol must equal. */
  function darkModules(bytes: string): number {
    const qr = qrcode(0, 'M');
    qr.addData(bytes, 'Byte');
    qr.make();
    let dark = 0;
    for (let y = 0; y < qr.getModuleCount(); y++) {
      for (let x = 0; x < qr.getModuleCount(); x++) {
        dark += qr.isDark(y, x) ? 1 : 0;
      }
    }
    return dark;
  }

  it('encodes UTF-8 bytes, not one truncated byte per character', () => {
    const symbol = qrSymbol('Gäste €');

    expect(symbol.path.match(/M/g)).toHaveLength(darkModules('G\xc3\xa4ste \xe2\x82\xac'));
    expect(symbol.path).not.toBe(qrSymbol('G\xe4ste \xac').path);
  });

  it('leaves four modules of quiet zone on every side', () => {
    const { size, path } = qrSymbol(wifiPayload(WPA));
    const points = [...path.matchAll(/M(\d+) (\d+)/g)].map((m) => [Number(m[1]), Number(m[2])]);

    expect(Math.min(...points.map(([x]) => x!))).toBe(4);
    expect(Math.min(...points.map(([, y]) => y!))).toBe(4);
    expect(Math.max(...points.map(([x]) => x!))).toBe(size - 5);
    expect(Math.max(...points.map(([, y]) => y!))).toBe(size - 5);
  });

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
