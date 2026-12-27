import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { TestBed } from '@angular/core/testing';
import type { AuditEntryDto } from '@gxp/api-client';
import { beforeEach, describe, expect, it } from 'vitest';

import { TextService } from '../core/i18n/text.service';
import { MODULE_EDITORS } from '../modules';
import { provideBox } from '../testing/box';
import { filesIn } from '../testing/files';
import { ACTION_TEXTS, FIELD_TEXTS, LogLine, Names, lineOf } from './log.model';

const NAMES: Names = {
  room: new Map([['3', 'Dachstudio']]),
  stay: new Map([['8', 'Familie Berger']]),
  asset: new Map([['5', 'haus.png']]),
  device: new Map([['3', 'Tablet Flur']]),
};

describe('the log in words', () => {
  let texts: TextService;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: provideBox() });
    texts = TestBed.inject(TextService);
    texts.choose('de');
  });

  function line(entry: Partial<AuditEntryDto>): LogLine {
    return lineOf(
      {
        id: 1,
        occurredAt: '2026-12-25T10:30:00Z',
        actor: 'lisa',
        address: '192.168.1.20',
        viaProxy: false,
        action: 'update',
        entity: 'room',
        fields: [],
        ...entry,
      },
      NAMES,
      MODULE_EDITORS,
      { t: texts.t, language: texts.language() },
    );
  }

  it('names what changed and who did it', () => {
    expect(line({ entityId: '3', fields: ['code', 'displayName'] })).toMatchObject({
      what: 'Zimmer geändert: Dachstudio',
      details: 'Kürzel, Name',
      who: 'lisa',
    });
    expect(line({ action: 'confirm', entityId: '3' }).what).toBe(
      'Bildschirm mit einem Zimmer gekoppelt: Dachstudio',
    );
    expect(line({ entity: 'device', action: 'rename', entityId: '3' }).what).toBe(
      'Bildschirm umbenannt: Tablet Flur',
    );

    texts.choose('en');
    expect(line({ entity: 'stay', entityId: '8', fields: ['checkOut'] })).toMatchObject({
      what: 'Stay changed: Familie Berger',
      details: 'Departure',
    });
  });

  it('says when something is deleted by now', () => {
    expect(line({ entityId: '4', action: 'create' }).what).toBe(
      'Zimmer angelegt (inzwischen gelöscht)',
    );
    expect(line({ entity: 'widgets', action: 'replace', entityId: '4' }).what).toBe(
      'Widgets eines Zimmers geändert (inzwischen gelöscht)',
    );
    expect(line({ entityId: '4', action: 'delete' }).what).toBe('Zimmer gelöscht');
  });

  it('tells the menu of the house from that of a room', () => {
    const menu = { entity: 'menu-config', action: 'replace' };

    expect(line({ ...menu, entityId: 'property' }).what).toBe('Menü geändert');
    expect(line({ ...menu, entityId: '3' }).what).toBe('Menü eines Zimmers geändert: Dachstudio');
  });

  it('names the fields of a section as the section does', () => {
    const section = { entity: 'module-content', action: 'replace' };

    expect(line({ ...section, entityId: 'wlan', fields: ['password', 'ssid'] })).toMatchObject({
      what: 'Bereich geändert: WLAN',
      details: 'Passwort, Netzwerkname',
    });
    // a section that this version does not have
    expect(line({ ...section, entityId: 'sauna', fields: ['heat'] })).toMatchObject({
      what: 'Bereich geändert: sauna',
      details: 'sonstige Angabe „heat“',
    });
  });

  it('names the version that was requested and the settings for updates', () => {
    expect(line({ entity: 'update', action: 'update-check' }).what).toBe(
      'Nach einer neuen Version gesucht',
    );
    expect(line({ entity: 'update', action: 'update-apply', entityId: '1.0.7' }).what).toBe(
      'Neue Version sofort angefordert: 1.0.7',
    );
    expect(
      line({ entity: 'update-settings', entityId: '1', fields: ['applyAt', 'autoUpdateEnabled'] }),
    ).toMatchObject({
      what: 'Einstellungen für Updates geändert',
      details: 'Uhrzeit für Updates, Automatische Updates',
    });
  });

  it('tells logins from others, and who was not logged in', () => {
    const login = { entity: 'user', entityId: 'lisa' };

    expect(line({ ...login, action: 'login-success' })).toMatchObject({
      what: 'Angemeldet',
      details: 'Adresse 192.168.1.20',
      who: 'lisa',
    });
    expect(line({ ...login, action: 'login-failure', actor: undefined })).toMatchObject({
      what: 'Anmeldung fehlgeschlagen: lisa',
      who: 'Nicht angemeldet',
    });
    expect(
      line({ entity: 'user', action: 'login-failure', actor: undefined, viaProxy: true }),
    ).toMatchObject({
      what: 'Anmeldung fehlgeschlagen',
      details: 'Adresse 192.168.1.20, von außerhalb des Hauses',
    });
    expect(
      line({ ...login, action: 'password-reset', actor: undefined, address: 'console' }),
    ).toMatchObject({ what: 'Neues Passwort gesetzt: lisa', who: 'Befehl auf der Box' });
  });

  it('still reads when a later version of the box wrote it', () => {
    expect(line({ entity: 'calendar', action: 'import', entityId: '7' })).toMatchObject({
      what: 'Sonstige Änderung',
      details: 'Bei der Box heißt sie „calendar import“',
      who: 'lisa',
    });
    expect(line({ entity: 'constructor', action: 'name' }).what).toBe('Sonstige Änderung');
    expect(line({ entityId: '3', fields: ['constructor', 'code'] }).details).toBe(
      'sonstige Angabe „constructor“, Kürzel',
    );
  });

  describe('compared with what the backend writes', () => {
    const SOURCES = resolve(process.cwd(), '..', 'backend', 'app', 'src', 'main', 'java');
    const java = filesIn(SOURCES)
      .filter((file) => file.endsWith('.java'))
      .map((file) => readFileSync(file, 'utf8'))
      .join('\n');
    const constants = new Map(
      [...java.matchAll(/String ((?:ACTION|ENTITY)_\w+) = "([^"]+)"/g)].map(
        ([, name, value]) => [name!, value!] as const,
      ),
    );
    /** Every use of an action together with the thing it is recorded for, and what follows. */
    const recorded = [
      ...java.matchAll(
        /(ACTION_\w+)(?:,|\);\s*\w+\.setString\(\d,)\s*(?:AuditControl\.)?(ENTITY_\w+)([^;]*;)/g,
      ),
    ].map(([, action, entity, rest]) => ({
      action: constants.get(action!)!,
      entity: constants.get(entity!)!,
      comparesFields: rest!.includes('changedFields('),
    }));

    it('has a text for every action', () => {
      expect(recorded.filter(({ action, entity }) => !ACTION_TEXTS[entity]?.[action])).toEqual([]);
      // none was overlooked, and no text is left over
      const values = (kind: string) =>
        [...constants].filter(([name]) => name.startsWith(kind)).map(([, value]) => value);
      expect(new Set(recorded.map(({ action }) => action))).toEqual(new Set(values('ACTION')));
      expect(new Set(recorded.map(({ entity }) => entity))).toEqual(new Set(values('ENTITY')));
      const known = Object.entries(ACTION_TEXTS).flatMap(([entity, actions]) =>
        Object.keys(actions).map((action) => `${entity} ${action}`),
      );
      expect(new Set(recorded.map(({ action, entity }) => `${entity} ${action}`))).toEqual(
        new Set(known),
      );
    });

    it('has the fields of everything that it compares', () => {
      const compared = recorded.filter(({ comparesFields }) => comparesFields);

      expect(new Set(compared.map(({ entity }) => entity))).toEqual(
        new Set([...Object.keys(FIELD_TEXTS), 'module-content']),
      );
    });

    it('has a name for every section', () => {
      const sections = [...java.matchAll(/public String key\(\) \{\s*return "([^"]+)"/g)].map(
        ([, key]) => key,
      );

      expect(sections.length).toBeGreaterThan(1);
      expect(new Set(MODULE_EDITORS.map(({ key }) => key))).toEqual(new Set(sections));
    });
  });
});
