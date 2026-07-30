import { Routes } from '@angular/router';
import { dashboardChildRoutes } from './features/dashboard/dashboard.routes';
import { authGuard } from './core/auth/auth.guard';

export const routes: Routes = [
  { path: '', loadComponent: () => import('./pages/home/home.component').then(m => m.HomeComponent) },
  { path: 'login', loadComponent: () => import('./auth/login/login.component').then(m => m.LoginComponent) },
  { path: 'reset-password', loadComponent: () => import('./features/reset-password/reset-password.component').then(m => m.ResetPasswordComponent) },
  {
    path: 'shop-print/orders/:orderId',
    canActivate: [authGuard],
    loadComponent: () => import('./shop/pages/approval-print/approval-print.component').then(m => m.ShopApprovalPrintComponent)
  },
  {
    path: 'dashboard/shop/orders/:orderId/approval-print',
    canActivate: [authGuard],
    loadComponent: () => import('./shop/pages/approval-print/approval-print.component').then(m => m.ShopApprovalPrintComponent)
  },
  {
    path: 'dashboard',
    canActivate: [authGuard],
    loadComponent: () => import('./features/dashboard/dashboard.component').then(m => m.DashboardComponent),
    children: dashboardChildRoutes
  },
  { path: '**', redirectTo: '' }
];
