import { describe, expect, it } from 'vitest';

import { NoticeSpaceService, type NoticeDirective } from './notice-space';

describe('NoticeSpaceService', () => {
  it("keeps the banner's room when the pill it replaced goes after it came", () => {
    const space = new NoticeSpaceService();
    const pill = {} as NoticeDirective;
    const banner = {} as NoticeDirective;

    space.measured(pill, 28);
    space.measured(banner, 74);
    space.gone(pill);
    expect(space.height()).toBe(74);

    space.gone(banner);
    expect(space.height()).toBeNull();
  });
});
