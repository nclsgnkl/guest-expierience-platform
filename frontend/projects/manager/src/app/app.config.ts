import { provideHttpClient, withInterceptors } from '@angular/common/http';
import {
  ApplicationConfig,
  provideBrowserGlobalErrorListeners,
  provideZonelessChangeDetection,
} from '@angular/core';
import { provideRouter, withComponentInputBinding, withRouterConfig } from '@angular/router';
import { Configuration } from '@gxp/api-client';
import { provideIcons } from '@ng-icons/core';

import { ICONS } from './app.icons';
import { routes } from './app.routes';
import { sessionInterceptor } from './core/session/session.interceptor';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideZonelessChangeDetection(),
    provideRouter(
      routes,
      withComponentInputBinding(),
      // so that Back still leads back after somebody chose to stay on a page
      withRouterConfig({ canceledNavigationResolution: 'computed' }),
    ),
    provideHttpClient(withInterceptors([sessionInterceptor])),
    // the box that served the app
    { provide: Configuration, useValue: new Configuration({ basePath: '' }) },
    provideIcons(ICONS),
  ],
};
