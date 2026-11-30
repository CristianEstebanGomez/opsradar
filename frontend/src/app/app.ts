import { Component, inject } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { OpsApiService } from './core/ops-api.service';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  template: `
    <div class="min-h-screen flex flex-col bg-[#090b0e] text-[#f3f5f7]">
      <header class="sticky top-0 z-30 bg-[#101419] border-b border-[#242d3a]">
        <div class="max-w-[1440px] mx-auto px-4 h-14 flex items-center justify-between gap-4">
          <div class="flex items-center gap-6">
            <a routerLink="/war-room" class="flex items-center gap-2.5 shrink-0 cursor-pointer">
              <svg class="w-7 h-7" viewBox="0 0 32 32" fill="none" aria-hidden="true">
                <rect width="32" height="32" rx="4" fill="#090B0E" stroke="#242D3A" />
                <circle cx="16" cy="16" r="8" stroke="#F59E0B" stroke-width="2" />
                <circle cx="16" cy="16" r="2.5" fill="#10B981" />
                <path d="M16 4V9M28 16H23" stroke="#F59E0B" stroke-width="2" stroke-linecap="square" />
              </svg>
              <span class="text-lg font-bold tracking-tight text-[#f3f5f7]">OpsRadar</span>
            </a>

            <nav class="hidden md:flex items-center gap-1" aria-label="Primary SRE sections">
              <a
                routerLink="/war-room"
                routerLinkActive="!text-[#f59e0b] !border-[#f59e0b]"
                class="px-3 py-4 text-sm font-semibold text-[#94a3b8] border-b-2 border-transparent hover:text-[#f3f5f7] transition-colors cursor-pointer whitespace-nowrap"
              >
                Incident War-Room
              </a>
              <a
                routerLink="/commander"
                routerLinkActive="!text-[#f59e0b] !border-[#f59e0b]"
                class="px-3 py-4 text-sm font-semibold text-[#94a3b8] border-b-2 border-transparent hover:text-[#f3f5f7] transition-colors cursor-pointer whitespace-nowrap"
              >
                AI Commander
              </a>
              <a
                routerLink="/logs"
                routerLinkActive="!text-[#f59e0b] !border-[#f59e0b]"
                class="px-3 py-4 text-sm font-semibold text-[#94a3b8] border-b-2 border-transparent hover:text-[#f3f5f7] transition-colors cursor-pointer whitespace-nowrap"
              >
                DuckDB Log SQL
              </a>
              <a
                routerLink="/slos"
                routerLinkActive="!text-[#f59e0b] !border-[#f59e0b]"
                class="px-3 py-4 text-sm font-semibold text-[#94a3b8] border-b-2 border-transparent hover:text-[#f3f5f7] transition-colors cursor-pointer whitespace-nowrap"
              >
                SLOs &amp; OTLP
              </a>
            </nav>
          </div>

          <div class="flex items-center gap-3">
            @if (api.demoToken()) {
              <span
                class="px-2.5 py-1 rounded text-xs font-mono-num font-semibold bg-[#064e3b] text-[#6ee7b7] border border-[#10b981]"
              >
                JWT: {{ api.demoUsername() }}
              </span>
            } @else {
              <button
                type="button"
                (click)="signInDemo()"
                class="px-3 py-1.5 rounded text-xs font-bold bg-[#f59e0b] text-[#090b0e] hover:bg-[#fbbf24] transition-colors cursor-pointer whitespace-nowrap"
              >
                Commander Login
              </button>
            }
          </div>
        </div>

        <nav class="flex md:hidden border-t border-[#242d3a] bg-[#161c24] overflow-x-auto" aria-label="Mobile sections">
          <a
            routerLink="/war-room"
            routerLinkActive="!text-[#f59e0b] bg-[#101419]"
            class="px-3 py-2 text-xs font-semibold text-[#94a3b8] whitespace-nowrap"
            >War-Room</a
          >
          <a
            routerLink="/commander"
            routerLinkActive="!text-[#f59e0b] bg-[#101419]"
            class="px-3 py-2 text-xs font-semibold text-[#94a3b8] whitespace-nowrap"
            >AI Commander</a
          >
          <a
            routerLink="/logs"
            routerLinkActive="!text-[#f59e0b] bg-[#101419]"
            class="px-3 py-2 text-xs font-semibold text-[#94a3b8] whitespace-nowrap"
            >Log SQL</a
          >
          <a
            routerLink="/slos"
            routerLinkActive="!text-[#f59e0b] bg-[#101419]"
            class="px-3 py-2 text-xs font-semibold text-[#94a3b8] whitespace-nowrap"
            >SLOs</a
          >
        </nav>
      </header>

      <main class="flex-1 max-w-[1440px] w-full mx-auto px-4 py-4">
        <router-outlet />
      </main>

      <footer class="border-t border-[#242d3a] bg-[#101419] py-2.5 px-4 text-xs text-[#94a3b8]">
        <div class="max-w-[1440px] mx-auto flex flex-wrap items-center justify-between gap-2">
          <span>OpsRadar — Distributed OpenTelemetry Mesh, DuckDB SQL Sandbox &amp; AI Incident Commander</span>
          <span class="font-mono-num">Spring Boot 3.5 · FastAPI · PostgreSQL · Redis</span>
        </div>
      </footer>
    </div>
  `,
})
export class AppComponent {
  readonly api = inject(OpsApiService);

  signInDemo(): void {
    void this.api.ensureDemoAuth();
  }
}
