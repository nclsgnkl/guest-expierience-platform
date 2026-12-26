import type { WidgetFieldDto } from '@gxp/api-client';

/** By the field's name; always a list: a toggle holds `true` or nothing. */
export type WidgetValues = Readonly<Record<string, readonly string[]>>;

type Fields = readonly WidgetFieldDto[];

/** What can be chosen in a field, given the values of the others. */
export function choicesOf(field: WidgetFieldDto, values: WidgetValues) {
  const choices = field.choices ?? [];
  if (field.dependsOn == null) {
    return choices;
  }
  const decisive = values[field.dependsOn] ?? [];
  return choices.filter(({ availableFor }) =>
    availableFor?.some((value) => decisive.includes(value)),
  );
}

/**
 * The value of every field as the box applies and takes it: only what is offered, and exactly one
 * for a single choice.
 */
export function settle(fields: Fields, chosen: WidgetValues): WidgetValues {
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
export function shownFields(fields: Fields, values: WidgetValues): Fields {
  return fields.filter(
    (field) =>
      field.kind === 'toggle' ||
      choicesOf(field, values).length > (field.kind === 'single' ? 1 : 0),
  );
}

/** Whether both choose the same, in whatever order. */
export function sameValues(one: WidgetValues, other: WidgetValues): boolean {
  const listed = (values: WidgetValues, name: string) =>
    JSON.stringify([...(values[name] ?? [])].sort());
  return Object.keys({ ...one, ...other }).every(
    (name) => listed(one, name) === listed(other, name),
  );
}

/** Not while the box doesn't know the choices of a field: saving would delete what was chosen. */
export function areKnown(fields: Fields): boolean {
  return fields.every(({ kind, choices }) => kind === 'toggle' || choices != null);
}
