import { afterEach, describe, expect, it, vi } from 'vitest';

import { WLAN_MODULE } from './wlan.definition';

const WPA = {
  ssid: 'Gästehaus Meeresblick',
  security: 'WPA',
  password: 'Meeresrauschen-77',
  hidden: false,
  note: {},
};
const OPEN = { ssid: 'Gast', security: 'OPEN', password: null, hidden: true, note: {} };

describe('WLAN_MODULE', () => {
  afterEach(() => vi.restoreAllMocks());

  it('keeps name and password exactly as sent, spaces included', () => {
    const content = WLAN_MODULE.parse(
      { ...WPA, ssid: '  Gäste  WLAN ', password: ' pass word ' },
      'de',
    );

    expect(content).toMatchObject({ ssid: '  Gäste  WLAN ', password: ' pass word ', note: null });
  });

  it('takes an open network without a password', () => {
    expect(WLAN_MODULE.parse(OPEN, 'de')).toMatchObject({ security: 'OPEN', password: null });
  });

  it.each([
    ['no view', null],
    ['another shape altogether', { rows: [] }],
    ['an empty name', { ...WPA, ssid: '' }],
    ['a 33-character name', { ...WPA, ssid: 'x'.repeat(33) }],
    ['an unknown security mode', { ...WPA, security: 'WEP' }],
    ['WPA without a password', { ...WPA, password: null }],
    ['a short password', { ...WPA, password: '1234567' }],
    ['a long password', { ...WPA, password: 'x'.repeat(64) }],
    ['an open network with a password', { ...OPEN, password: 'Meeresrauschen-77' }],
    ['no hidden flag', { ...WPA, hidden: undefined }],
    ['a note that is no language map', { ...WPA, note: 'Flur' }],
    ['a note without the default language', { ...WPA, note: { en: 'Hallway' } }],
  ])('cannot show %s', (_, broken) => {
    expect(WLAN_MODULE.parse(broken, 'de')).toBeNull();
  });

  it('keeps the credentials when filled placeholders push the note past 240 characters', () => {
    const note = 'x'.repeat(2000);

    expect(WLAN_MODULE.parse({ ...WPA, note: { de: note } }, 'de')).toMatchObject({
      ssid: WPA.ssid,
      password: WPA.password,
      note: { de: note },
    });
  });

  it('logs nothing, whether it accepts or rejects', () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug', 'trace'] as const).map((level) =>
      vi.spyOn(console, level).mockImplementation(() => undefined),
    );

    WLAN_MODULE.parse(WPA, 'de');
    WLAN_MODULE.parse({ ...WPA, security: 'WEP' }, 'de');

    for (const spy of spies) {
      expect(spy).not.toHaveBeenCalled();
    }
  });

  it('picks note and UI texts in one language, the credentials untouched', () => {
    const content = WLAN_MODULE.parse({ ...WPA, note: { de: 'Flur', en: 'Hallway' } }, 'de')!;

    const screen = WLAN_MODULE.resolve(content, (value) => value['en']!);

    expect(screen.note).toBe('Hallway');
    expect(screen.texts.network).toBe('Network');
    expect(screen.ssid).toBe(WPA.ssid);
    expect(screen.password).toBe(WPA.password);
  });
});
