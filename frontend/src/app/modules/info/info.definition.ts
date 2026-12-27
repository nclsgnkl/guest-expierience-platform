import type { JumpParams } from '../../core/modules/jump';
import {
  type Localized,
  type ModuleDefinition,
  localizedOrNull,
} from '../../core/modules/module-api';
import { InfoModuleComponent } from './info-module.component';
import { INFO_TEXTS, type InfoTexts } from './info.texts';

/** The sections a topic can point to. */
const LINKS = ['wlan', 'surroundings', 'transit', 'weather'] as const;
export type InfoLink = (typeof LINKS)[number];

export interface InfoRow<TText = string> {
  readonly label: TText;
  readonly value: TText;
  /** `FACT`: a short one, shown large. */
  readonly style: 'FACT' | 'TEXT';
}

export interface InfoTopic<TText = string> {
  readonly id: string;
  readonly title: TText;
  readonly lede: TText | null;
  readonly rows: readonly InfoRow<TText>[];
  readonly links: readonly InfoLink[];
}

export interface InfoContent<TText = string> {
  /** In the host's order, never empty. */
  readonly topics: readonly InfoTopic<TText>[];
}

export interface InfoScreen extends InfoContent {
  readonly texts: InfoTexts;
}

/* The counts `api/modules/info.yaml` declares, checked here because nothing enforces them on a
   served payload. Its length limits bound templates only, not the resolved texts. */
const MAX_TOPICS = 20;
const MAX_ROWS = 10;

type Fields = Record<string, unknown>;

function fields(value: unknown): Fields {
  return typeof value === 'object' && value !== null ? (value as Fields) : {};
}

function isLink(value: unknown): value is InfoLink {
  return (LINKS as readonly unknown[]).includes(value);
}

function distinct(values: readonly unknown[]): boolean {
  return new Set(values).size === values.length;
}

/** The server sends `{}` for none. */
function noLede(value: unknown): boolean {
  return value === undefined || (value !== null && Object.keys(fields(value)).length === 0);
}

function row(value: unknown, defaultLanguage: string): InfoRow<Localized<string>> | null {
  const entry = fields(value);
  const label = localizedOrNull(entry['label'], defaultLanguage);
  const text = localizedOrNull(entry['value'], defaultLanguage);
  const style = entry['style'];
  return label && text && (style === 'FACT' || style === 'TEXT')
    ? { label, value: text, style }
    : null;
}

function topic(value: unknown, defaultLanguage: string): InfoTopic<Localized<string>> | null {
  const entry = fields(value);
  const { id, rows, links } = entry;
  const title = localizedOrNull(entry['title'], defaultLanguage);
  const lede = noLede(entry['lede'])
    ? null
    : (localizedOrNull(entry['lede'], defaultLanguage) ?? undefined);
  if (
    typeof id !== 'string' ||
    title === null ||
    lede === undefined ||
    !Array.isArray(rows) ||
    rows.length > MAX_ROWS ||
    !Array.isArray(links) ||
    !links.every(isLink) ||
    !distinct(links)
  ) {
    return null;
  }
  const parsed = rows.map((one) => row(one, defaultLanguage));
  return parsed.every((one) => one !== null) ? { id, title, lede, rows: parsed, links } : null;
}

/** Rejects, never truncates: a cut-off code must not reach the screen. */
function parse(view: unknown, defaultLanguage: string): InfoContent<Localized<string>> | null {
  const list = fields(view)['topics'];
  if (!Array.isArray(list) || list.length === 0 || list.length > MAX_TOPICS) {
    return null;
  }
  const topics = list.map((one) => topic(one, defaultLanguage));
  return topics.every((one) => one !== null) && distinct(topics.map((one) => one.id))
    ? { topics }
    : null;
}

export const INFO_MODULE: ModuleDefinition<InfoContent<Localized<string>>, InfoScreen> = {
  key: 'info',
  parse,
  resolve: ({ topics }, text) => ({
    topics: topics.map(({ id, title, lede, rows, links }) => ({
      id,
      title: text(title),
      lede: lede && text(lede),
      rows: rows.map(({ label, value, style }) => ({
        label: text(label),
        value: text(value),
        style,
      })),
      links,
    })),
    texts: { related: text(INFO_TEXTS.related) },
  }),
  component: InfoModuleComponent,
  parseParams(params): JumpParams['info'] | null {
    const { topic } = fields(params);
    return typeof topic === 'string' ? { topic } : null;
  },
};
