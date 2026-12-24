import { describe, expect, it } from 'vitest';

import {
  settle,
  shownFields,
  usable,
  type SettingField,
  type WidgetSettings,
} from './widget-settings';

const text = (label: string) => ({ de: label, en: label });
const field = (name: string, rest: Partial<SettingField>): SettingField => ({
  name,
  kind: 'multiple',
  label: text(name),
  hint: null,
  dependsOn: null,
  choices: [],
  ...rest,
});
const choice = (value: string, ...availableFor: string[]) => ({
  value,
  label: text(value),
  availableFor,
});

/** Stop `c` has no lines. */
const settings = (stops = ['a', 'b', 'c'], values = {}): WidgetSettings => ({
  fields: [
    field('stop', { kind: 'single', choices: stops.map((stop) => choice(stop)) }),
    field('lines', {
      dependsOn: 'stop',
      choices: [choice('7', 'a', 'b'), choice('16', 'a'), choice('2', 'b')],
    }),
    field('wind', { kind: 'toggle' }),
  ],
  values: { stop: ['a'], lines: [], wind: [], ...values },
});

describe('settle', () => {
  it('counts only what the deciding choice offers, in the order of the offer', () => {
    const chosen = { lines: ['16', '7', '2'], wind: ['true'] };
    expect(settle(settings(), { ...chosen, stop: ['a'] })).toEqual({
      stop: ['a'],
      lines: ['7', '16'],
      wind: ['true'],
    });
    expect(settle(settings(), { ...chosen, stop: ['b'] })['lines']).toEqual(['7', '2']);
    expect(settle(settings(), { ...chosen, stop: ['c'] })['lines']).toEqual([]);
  });

  it('takes the first of a single choice when the chosen one is gone, and names every field', () => {
    expect(settle(settings(), { stop: ['old'] })).toEqual({ stop: ['a'], lines: [], wind: [] });
    const dependent = {
      fields: [
        settings().fields[0]!,
        field('platform', {
          kind: 'single',
          dependsOn: 'stop',
          choices: [choice('1', 'a'), choice('2', 'b'), choice('3', 'b')],
        }),
      ],
      values: {},
    };
    expect(settle(dependent, { stop: ['b'], platform: ['1'] })['platform']).toEqual(['2']);
  });
});

describe('shownFields', () => {
  const names = (of: WidgetSettings) => shownFields(of, settle(of, of.values)).map((f) => f.name);

  it('leaves out a single choice with one option and a field without any', () => {
    expect(names(settings())).toEqual(['stop', 'lines', 'wind']);
    expect(names(settings(['a']))).toEqual(['lines', 'wind']);
    expect(names(settings(undefined, { stop: ['c'] }))).toEqual(['stop', 'wind']);
  });
});

describe('usable', () => {
  const { fields, values } = settings();
  const [stop, lines, wind] = fields;

  it('is not while the box does not know the choices of a field, whatever else there is', () => {
    const unknown = { ...lines!, choices: null };
    expect(usable({ fields: [stop!, unknown], values })).toBe(false);
    expect(usable({ fields: [stop!, unknown, wind!], values })).toBe(false);
  });

  it('is while there is none, so that the other fields can be changed', () => {
    expect(usable({ fields: [stop!, { ...lines!, choices: [] }], values })).toBe(true);
  });

  it('is not without anything to decide', () => {
    const { fields, values } = settings(['c'], { stop: ['c'] });
    expect(usable({ fields: fields.slice(0, 2), values })).toBe(false);
  });

  it('is while only the chosen stop has no lines', () => {
    expect(usable(settings(undefined, { stop: ['c'] }))).toBe(true);
  });
});
