import type { InfoModuleContentDto } from '@gxp/api-client';
import { phosphorInfo } from '@ng-icons/phosphor-icons/regular';

import type { ModuleEditor } from '../../core/modules/module-api';

export const INFO_EDITOR: ModuleEditor = {
  key: 'info',
  name: { de: 'Hausinfos', en: 'House info' },
  icon: phosphorInfo,
  contents: {
    rows: { de: 'Zeilen', en: 'Rows' },
  } satisfies Record<keyof InfoModuleContentDto, ModuleEditor['name']>,
  load: () => import('./info.component').then((file) => file.InfoComponent),
};
