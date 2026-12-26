import { describe, expect, it } from 'vitest';

import { clockTyped, dayTyped } from './typed';

describe('dayTyped', () => {
  it('reads the day before the month', () => {
    expect(dayTyped('03.04.2026')).toBe('2026-04-03');
    expect(dayTyped('27.12.2026')).toBe('2026-12-27');
    expect(dayTyped('03/04/2026')).toBe('2026-04-03');
  });

  it('takes what people type on a phone', () => {
    for (const text of ['3.4.26', ' 3. 4. 2026 ', '03-04-2026', '03042026', '030426']) {
      expect(dayTyped(text), text).toBe('2026-04-03');
    }
  });

  it('refuses days that do not exist and dates that are not finished', () => {
    for (const text of [
      '31.02.2026',
      '29.02.2027',
      '12.27.2026',
      '3.4.',
      '3.4.202',
      'morgen',
      '',
    ]) {
      expect(dayTyped(text), text).toBeUndefined();
    }
    expect(dayTyped('29.02.2028')).toBe('2028-02-29');
  });

  it('refuses years that can only be mistakes', () => {
    expect(dayTyped('03.04.0026')).toBeUndefined();
    expect(dayTyped('31.12.9999')).toBeUndefined();
  });
});

describe('clockTyped', () => {
  it('completes what was typed', () => {
    expect(['15:00', '9:30', '9.30', '0930', '9', '15 Uhr'].map(clockTyped)).toEqual([
      '15:00',
      '09:30',
      '09:30',
      '09:30',
      '09:00',
      '15:00',
    ]);
  });

  it('refuses times that do not exist', () => {
    for (const text of ['24:00', '12:60', '9:5', 'mittags', '']) {
      expect(clockTyped(text), text).toBeUndefined();
    }
  });
});
