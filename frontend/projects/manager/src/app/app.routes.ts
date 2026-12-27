import { Routes } from '@angular/router';

import type { TextKey } from './core/i18n/text.service';
import { askBeforeLeaving } from './core/page/unsaved-changes';
import { MODULE_EDITORS } from './modules';

export const routes: Routes = [
  {
    path: '',
    pathMatch: 'full',
    loadComponent: () =>
      import('./overview/overview.component').then((file) => file.OverviewComponent),
  },
  {
    path: 'stays',
    loadComponent: () => import('./stays/stays.component').then((file) => file.StaysComponent),
    children: ['new', ':id'].map((path) => ({
      path,
      canDeactivate: [askBeforeLeaving],
      loadComponent: () =>
        import('./stays/stay-editor.component').then((file) => file.StayEditorComponent),
    })),
  },
  {
    path: 'rooms',
    loadComponent: () => import('./rooms/rooms.component').then((file) => file.RoomsComponent),
    children: [
      {
        path: 'pair',
        canDeactivate: [askBeforeLeaving],
        loadComponent: () => import('./rooms/pair.component').then((file) => file.PairComponent),
      },
      {
        path: 'screens/:id',
        canDeactivate: [askBeforeLeaving],
        loadComponent: () =>
          import('./rooms/screen-editor.component').then((file) => file.ScreenEditorComponent),
      },
      {
        path: ':id/look',
        canDeactivate: [askBeforeLeaving],
        loadComponent: () =>
          import('./rooms/room-look.component').then((file) => file.RoomLookComponent),
      },
      ...['new', ':id'].map((path) => ({
        path,
        canDeactivate: [askBeforeLeaving],
        loadComponent: () =>
          import('./rooms/room-editor.component').then((file) => file.RoomEditorComponent),
      })),
    ],
  },
  // for the property, and for a room that deviates from it
  ...['home', 'rooms/:id/home'].map((path) => ({
    path,
    canDeactivate: [askBeforeLeaving],
    loadComponent: () => import('./home/home.component').then((file) => file.HomeComponent),
  })),
  ...['menu', 'rooms/:id/menu'].map((path) => ({
    path,
    canDeactivate: [askBeforeLeaving],
    loadComponent: () => import('./menu/menu.component').then((file) => file.MenuComponent),
  })),
  {
    path: 'greeting',
    canDeactivate: [askBeforeLeaving],
    loadComponent: () =>
      import('./greeting/greeting.component').then((file) => file.GreetingComponent),
  },
  {
    path: 'property',
    canDeactivate: [askBeforeLeaving],
    loadComponent: () =>
      import('./property/property.component').then((file) => file.PropertyComponent),
  },
  ...MODULE_EDITORS.map(({ key, load }) => ({
    path: `sections/${key}`,
    canDeactivate: [askBeforeLeaving],
    loadComponent: load,
  })),
  {
    path: 'welcome',
    data: { name: 'welcome.name' satisfies TextKey },
    loadComponent: () =>
      import('./onboarding/welcome.component').then((file) => file.WelcomeComponent),
  },
  {
    path: 'setup',
    data: { name: 'setup.name' satisfies TextKey },
    loadComponent: () => import('./onboarding/setup.component').then((file) => file.SetupComponent),
  },
  {
    path: 'factory-reset',
    data: { name: 'reset.name' satisfies TextKey },
    loadComponent: () =>
      import('./factory-reset/factory-reset.component').then((file) => file.FactoryResetComponent),
  },
  {
    path: 'log',
    loadComponent: () => import('./audit-log/log.component').then((file) => file.LogComponent),
  },
  {
    path: 'certificate',
    data: { withoutLogin: true },
    loadComponent: () =>
      import('./certificate/certificate.component').then((file) => file.CertificateComponent),
  },
  { path: '**', redirectTo: '' },
];
