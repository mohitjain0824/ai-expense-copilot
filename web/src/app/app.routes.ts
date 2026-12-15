import { Routes } from '@angular/router';

export const routes: Routes = [
  { path: '', loadComponent: () => import('./dashboard-page').then((m) => m.DashboardPage) },
  {
    path: 'transactions',
    loadComponent: () => import('./transactions-page').then((m) => m.TransactionsPage),
  },
  { path: 'upload', loadComponent: () => import('./upload-page').then((m) => m.UploadPage) },
  { path: 'chat', loadComponent: () => import('./chat-page').then((m) => m.ChatPage) },
  { path: '**', redirectTo: '' },
];
