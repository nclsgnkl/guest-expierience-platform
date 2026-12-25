import { provideHttpClient, withInterceptors } from '@angular/common/http';
import {
  ApplicationConfig,
  provideBrowserGlobalErrorListeners,
  provideZonelessChangeDetection,
} from '@angular/core';
import { provideRouter } from '@angular/router';
import { Configuration } from '@gxp/api-client';
import { provideIcons } from '@ng-icons/core';
import {
  phosphorCheck,
  phosphorHouse,
  phosphorList,
  phosphorUser,
  phosphorWarning,
} from '@ng-icons/phosphor-icons/regular';

import { routes } from './app.routes';
import { sessionInterceptor } from './core/session/session.interceptor';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideZonelessChangeDetection(),
    provideRouter(routes),
    provideHttpClient(withInterceptors([sessionInterceptor])),
    // the box that served the app
    { provide: Configuration, useValue: new Configuration({ basePath: '' }) },
    provideIcons({ phosphorCheck, phosphorHouse, phosphorList, phosphorUser, phosphorWarning }),
  ],
};
