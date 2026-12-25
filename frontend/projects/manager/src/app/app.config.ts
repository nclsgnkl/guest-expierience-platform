import {
  ApplicationConfig,
  provideBrowserGlobalErrorListeners,
  provideZonelessChangeDetection,
} from '@angular/core';
import { provideRouter } from '@angular/router';
import { provideIcons } from '@ng-icons/core';
import {
  phosphorCheck,
  phosphorHouse,
  phosphorList,
  phosphorUser,
} from '@ng-icons/phosphor-icons/regular';

import { routes } from './app.routes';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideZonelessChangeDetection(),
    provideRouter(routes),
    provideIcons({ phosphorCheck, phosphorHouse, phosphorList, phosphorUser }),
  ],
};
