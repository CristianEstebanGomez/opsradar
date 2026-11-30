import { Routes } from '@angular/router';

export const routes: Routes = [
  { path: '', redirectTo: 'war-room', pathMatch: 'full' },
  {
    path: 'war-room',
    loadComponent: () => import('./pages/war-room.page').then((m) => m.WarRoomPageComponent),
  },
  {
    path: 'commander',
    loadComponent: () => import('./pages/commander.page').then((m) => m.CommanderPageComponent),
  },
  {
    path: 'logs',
    loadComponent: () => import('./pages/logs.page').then((m) => m.LogsPageComponent),
  },
  {
    path: 'slos',
    loadComponent: () => import('./pages/slos.page').then((m) => m.SlosPageComponent),
  },
  { path: '**', redirectTo: 'war-room' },
];
