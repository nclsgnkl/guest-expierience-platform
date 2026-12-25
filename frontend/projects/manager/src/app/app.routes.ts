import { Routes } from '@angular/router';

export const routes: Routes = [
  {
    path: '',
    pathMatch: 'full',
    loadComponent: () => import('./start/start.component').then((file) => file.StartComponent),
  },
  { path: '**', redirectTo: '' },
];
