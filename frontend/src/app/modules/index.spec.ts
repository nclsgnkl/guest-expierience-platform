import { describe, expect, it } from 'vitest';

import { MODULES } from './index';

describe('MODULES', () => {
  it('has no two modules for one menu entry — the second would never show', () => {
    const keys = MODULES.map((module) => module.key);

    expect(new Set(keys).size).toBe(keys.length);
  });
});
