import { describe, expect, it } from 'vitest';

// Only here: what this app has to know about the guest app is compared with the real one.
import type { ResolvedMenuItem } from '../../../../../../src/app/core/content/property.model';
import { REGISTERED_ICONS } from '../../../../../../src/app/core/icons/registered-icons';
import { splitMenu } from '../../../../../../src/app/layout/sidebar/menu-split';
import { GUEST_ICONS, MENU_ICONS, guestIcon } from './guest-icons';
import { placesBeforeMore } from './menu-bar';

describe('what the manager app knows about the guest app', () => {
  it('are its icons', () => {
    expect(GUEST_ICONS).toEqual(REGISTERED_ICONS);
    for (const { name } of MENU_ICONS) {
      expect(guestIcon(name)).toBe(name);
    }
  });

  it('is where the menu goes on under "Mehr"', () => {
    for (let count = 1; count <= 12; count++) {
      const items = Array.from({ length: count }, (_, index) => ({
        id: `${index}`,
        label: `${index}`,
        icon: 'phosphorCircle',
        route: `/${index}`,
      })) as unknown as ResolvedMenuItem[];
      const { sidebar, hasOverflow } = splitMenu(items, '/0', null, 'de');

      expect(placesBeforeMore(count)).toBe(hasOverflow ? sidebar.length : undefined);
    }
  });
});
