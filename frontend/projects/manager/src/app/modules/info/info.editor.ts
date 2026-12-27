import type { InfoModuleContentDto } from '@gxp/api-client';
import { phosphorInfo } from '@ng-icons/phosphor-icons/regular';

import type { ModuleEditor } from '../../core/modules/module-api';

export const INFO_EDITOR: ModuleEditor = {
  key: 'info',
  name: { de: 'Hausinfos', en: 'House info' },
  icon: phosphorInfo,
  contents: {
    topics: { de: 'Themen', en: 'Topics' },
  } satisfies Record<keyof InfoModuleContentDto, ModuleEditor['name']>,
  setup: {
    text: {
      de: 'Antworten rund ums Haus, nach Themen: Check-out, Müll, Hausregeln.',
      en: 'Answers about the house, by topic: check-out, rubbish, house rules.',
    },
  },
  load: () => import('./info.component').then((file) => file.InfoComponent),
};
