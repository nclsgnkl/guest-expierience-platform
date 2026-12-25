import { Routes } from '@angular/router';

export const routes: Routes = [
  {
    path: '',
    pathMatch: 'full',
    loadComponent: () =>
      import('./overview/overview.component').then((file) => file.OverviewComponent),
  },
  {
    path: 'certificate',
    data: { withoutLogin: true },
    loadComponent: () =>
      import('./certificate/certificate.component').then((file) => file.CertificateComponent),
  },
  { path: '**', redirectTo: '' },
];
