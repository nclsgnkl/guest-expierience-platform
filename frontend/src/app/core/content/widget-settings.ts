import type { Localized } from './property.model';

/** By the field's name; always a list: a toggle holds `true` or nothing. */
export type SettingValues = Readonly<Record<string, readonly string[]>>;

export interface SettingChoice {
  readonly value: string;
  readonly label: Localized<string>;
  /** In a dependent field: the values of the deciding one with which there is this choice. */
  readonly availableFor: readonly string[];
}

export interface SettingField {
  readonly name: string;
  readonly kind: 'toggle' | 'single' | 'multiple';
  readonly label: Localized<string>;
  /** What choosing nothing means, when the module says so. */
  readonly hint: Localized<string> | null;
  /** The earlier single choice that decides which choices there are. */
  readonly dependsOn: string | null;
  /** Empty for a toggle. */
  readonly choices: readonly SettingChoice[];
}

export interface WidgetSettings {
  readonly fields: readonly SettingField[];
  readonly values: SettingValues;
}

/** What can be chosen in a field, given the values of the others. */
export function choicesOf(field: SettingField, values: SettingValues): readonly SettingChoice[] {
  const decisive = field.dependsOn === null ? null : (values[field.dependsOn] ?? []);
  return decisive === null
    ? field.choices
    : field.choices.filter((choice) =>
        choice.availableFor.some((value) => decisive.includes(value)),
      );
}

/**
 * The value of every field as it counts: only what is offered, and exactly one
 * for a single choice. What was chosen besides stays with the caller, for when
 * the deciding field changes back.
 */
export function settle({ fields }: WidgetSettings, chosen: SettingValues): SettingValues {
  const settled: Record<string, readonly string[]> = {};
  for (const field of fields) {
    const offered =
      field.kind === 'toggle' ? ['true'] : choicesOf(field, settled).map(({ value }) => value);
    const kept = offered.filter((value) => chosen[field.name]?.includes(value));
    settled[field.name] =
      field.kind === 'single' ? (kept.length > 0 ? kept : offered).slice(0, 1) : kept;
  }
  return settled;
}

/** The fields with something to decide. */
export function shownFields(
  { fields }: WidgetSettings,
  values: SettingValues,
): readonly SettingField[] {
  return fields.filter(
    (field) =>
      field.kind === 'toggle' ||
      choicesOf(field, values).length > (field.kind === 'single' ? 1 : 0),
  );
}

/**
 * Whether the settings can be opened. Not while a dependent field has no choice
 * with any value of the deciding one: the box does not know them right now, and
 * saving would delete what the guest chose there.
 */
export function usable(settings: WidgetSettings): boolean {
  return (
    settings.fields.every((field) => field.dependsOn === null || field.choices.length > 0) &&
    shownFields(settings, settle(settings, settings.values)).length > 0
  );
}

/** Both settled, so in the same order. */
export function sameValues(one: SettingValues, other: SettingValues): boolean {
  return JSON.stringify(one) === JSON.stringify(other);
}
