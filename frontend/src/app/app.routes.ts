import { Routes } from '@angular/router';
import { AdminLoginComponent } from './admin-login/admin-login';

export const routes: Routes = [
  {
    path: '',
    children: []
  },
  {
    path: 'admin/login',
    component: AdminLoginComponent
  },
  {
    path: 'admin',
    redirectTo: 'admin/login',
    pathMatch: 'full'
  },
  {
    path: '**',
    redirectTo: ''
  }
];
