import { Routes } from '@angular/router';

import { askBeforeLeaving } from './core/page/unsaved-changes';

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
    path: 'property',
    canDeactivate: [askBeforeLeaving],
    loadComponent: () =>
      import('./property/property.component').then((file) => file.PropertyComponent),
  },
  {
    path: 'certificate',
    data: { withoutLogin: true },
    loadComponent: () =>
      import('./certificate/certificate.component').then((file) => file.CertificateComponent),
  },
  { path: '**', redirectTo: '' },
];
