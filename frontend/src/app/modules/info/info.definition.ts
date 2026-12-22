import {
  type Localized,
  type ModuleDefinition,
  localizedOrNull,
} from '../../core/modules/module-api';
import { InfoModuleComponent } from './info-module.component';

export interface InfoContent<TText = string> {
  readonly rows: readonly { readonly label: TText; readonly value: TText }[];
}

/* The bounds `api/modules/info.yaml` declares for stored content, checked here
   because nothing enforces them on a served payload. */
const MAX_ROWS = 10;
const MAX_TEXT = 240;

/** Rejects, never truncates: a cut-off password must not reach the screen. */
function parse(view: unknown, defaultLanguage: string): InfoContent<Localized<string>> | null {
  const rows = (view as { rows?: unknown } | null | undefined)?.rows;
  if (!Array.isArray(rows) || rows.length > MAX_ROWS) {
    return null;
  }
  const parsed: { label: Localized<string>; value: Localized<string> }[] = [];
  for (const row of rows as readonly ({ label?: unknown; value?: unknown } | null)[]) {
    const label = localizedOrNull(row?.label, defaultLanguage, MAX_TEXT);
    const value = localizedOrNull(row?.value, defaultLanguage, MAX_TEXT);
    if (label === null || value === null) {
      return null;
    }
    parsed.push({ label, value });
  }
  return { rows: parsed };
}

export const INFO_MODULE: ModuleDefinition<InfoContent<Localized<string>>, InfoContent> = {
  key: 'info',
  parse,
  resolve: (content, text) => ({
    rows: content.rows.map((row) => ({ label: text(row.label), value: text(row.value) })),
  }),
  component: InfoModuleComponent,
};
