import {
  type Localized,
  type ModuleDefinition,
  localizedOrNull,
} from '../../core/modules/module-api';
import { WlanModuleComponent } from './wlan-module.component';
import { WLAN_TEXTS, type WlanTexts } from './wlan.texts';

export interface WlanNetwork {
  readonly ssid: string;
  readonly security: 'WPA' | 'OPEN';
  /** `null` exactly when the network is open. */
  readonly password: string | null;
  readonly hidden: boolean;
}

export interface WlanContent extends WlanNetwork {
  readonly note: Localized<string> | null;
}

/** What the screen renders: one language picked. */
export interface WlanScreen extends WlanNetwork {
  readonly note: string | null;
  readonly texts: WlanTexts;
}

/* The bounds `api/modules/wlan.yaml` declares, checked here because nothing
   enforces them on a served payload. */
const MAX_SSID = 32;
const MIN_PASSWORD = 8;
const MAX_PASSWORD = 63;
const MAX_NOTE = 240;

function lengthWithin(value: unknown, min: number, max: number): value is string {
  return typeof value === 'string' && value.length >= min && value.length <= max;
}

/** Rejects, never truncates or trims: name and password are used exactly as sent. */
function parse(view: unknown, defaultLanguage: string): WlanContent | null {
  if (typeof view !== 'object' || view === null) {
    return null;
  }
  const { ssid, security, password, hidden, note } = view as Record<string, unknown>;
  if (!lengthWithin(ssid, 1, MAX_SSID) || typeof hidden !== 'boolean') {
    return null;
  }

  let key: string | null = null;
  if (security === 'WPA') {
    if (!lengthWithin(password, MIN_PASSWORD, MAX_PASSWORD)) {
      return null;
    }
    key = password;
  } else if (security !== 'OPEN' || (password !== null && password !== undefined)) {
    return null;
  }

  // the server sends an empty map for "no note"
  let text: Localized<string> | null = null;
  if (typeof note !== 'object' || note === null || Object.keys(note).length > 0) {
    text = localizedOrNull(note, defaultLanguage, MAX_NOTE);
    if (text === null) {
      return null;
    }
  }

  return { ssid, security, password: key, hidden, note: text };
}

export const WLAN_MODULE: ModuleDefinition<WlanContent, WlanScreen> = {
  key: 'wlan',
  parse,
  resolve: (content, text) => ({
    ...content,
    note: content.note === null ? null : text(content.note),
    texts: {
      network: text(WLAN_TEXTS.network),
      password: text(WLAN_TEXTS.password),
      open: text(WLAN_TEXTS.open),
      hidden: text(WLAN_TEXTS.hidden),
      scan: text(WLAN_TEXTS.scan),
      qr: text(WLAN_TEXTS.qr),
    },
  }),
  component: WlanModuleComponent,
};
