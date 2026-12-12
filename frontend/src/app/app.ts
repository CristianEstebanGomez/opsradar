import { HttpErrorResponse } from '@angular/common/http';
import { Component, inject, signal } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { OpsApiService } from './core/ops-api.service';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  template: `
    <div class="min-h-screen flex flex-col bg-[#eeeeec] text-[#18191b]">
      <header class="sticky top-0 z-30 bg-[#ffffff] border-b border-[#d0d1cc]">
        <div class="max-w-[1440px] mx-auto px-4 h-14 flex items-center justify-between gap-4">
          <div class="flex items-center gap-6">
            <a routerLink="/" class="flex items-center gap-2.5 shrink-0 cursor-pointer">
              <svg class="w-7 h-7" viewBox="0 0 32 32" fill="none" aria-hidden="true">
                <rect width="32" height="32" rx="4" fill="#18191B" />
                <circle cx="16" cy="16" r="8" stroke="#C2501B" stroke-width="2" />
                <circle cx="16" cy="16" r="2.5" fill="#157F56" />
                <path d="M16 4V9M28 16H23" stroke="#EEEEEC" stroke-width="1.8" stroke-linecap="square" />
              </svg>
              <div class="leading-tight">
                <span class="text-base font-semibold tracking-tight text-[#18191b] block">OpsRadar</span>
                <span class="text-[10px] font-mono-num text-[#55585e] block uppercase">SRE Incident Workbench</span>
              </div>
            </a>

            <nav class="hidden md:flex items-center gap-1" aria-label="Primary SRE sections">
              <a routerLink="/" [routerLinkActiveOptions]="{ exact: true }"
                routerLinkActive="!text-[#c2501b] !border-[#c2501b]"
                class="px-3 py-4 text-xs font-semibold text-[#55585e] border-b-2 border-transparent whitespace-nowrap">
                Status
              </a>
              <a
                routerLink="/war-room"
                routerLinkActive="!text-[#c2501b] !border-[#c2501b]"
                class="px-3 py-4 text-xs font-semibold text-[#55585e] border-b-2 border-transparent hover:text-[#18191b] transition-colors cursor-pointer whitespace-nowrap"
              >
                Simulation lab
              </a>
            @if (api.demoToken()) {
              <a
                routerLink="/commander"
                routerLinkActive="!text-[#c2501b] !border-[#c2501b]"
                class="px-3 py-4 text-xs font-semibold text-[#55585e] border-b-2 border-transparent hover:text-[#18191b] transition-colors cursor-pointer whitespace-nowrap"
              >
                AI triage
              </a>
            }
            @if (api.demoToken()) {
              <a
                routerLink="/logs"
                routerLinkActive="!text-[#c2501b] !border-[#c2501b]"
                class="px-3 py-4 text-xs font-semibold text-[#55585e] border-b-2 border-transparent hover:text-[#18191b] transition-colors cursor-pointer whitespace-nowrap"
              >
                Logs &amp; traces
              </a>
            }
              <a
                routerLink="/slos"
                routerLinkActive="!text-[#c2501b] !border-[#c2501b]"
                class="px-3 py-4 text-xs font-semibold text-[#55585e] border-b-2 border-transparent hover:text-[#18191b] transition-colors cursor-pointer whitespace-nowrap"
              >
                Service reliability
              </a>
            </nav>
          </div>

          <div class="flex items-center gap-2.5">
            <span
              class="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-mono-num font-medium border"
              [class]="
                api.liveMeshStatus() === 'CRITICAL'
                  ? 'bg-[#fef2f2] text-[#c81e1e] border-[#fecaca]'
                  : api.liveMeshStatus() === 'DEGRADED'
                    ? 'bg-[#fffbeb] text-[#b45309] border-[#fde68a]'
                    : 'bg-[#ecfdf5] text-[#157f56] border-[#a7f3d0]'
              "
            >
              <span
                class="w-1.5 h-1.5 rounded-full"
                [class]="
                  api.liveMeshStatus() === 'CRITICAL'
                    ? 'bg-[#c81e1e]'
                    : api.liveMeshStatus() === 'DEGRADED'
                      ? 'bg-[#b45309]'
                      : 'bg-[#157f56]'
                "
              ></span>
              {{ api.liveMeshStatus() }}
            </span>

            @if (api.demoToken()) {
              <button
                type="button"
                (click)="refreshSession()"
                class="px-2.5 py-1 rounded text-xs font-mono-num font-medium bg-[#e4e4e0] text-[#18191b] border border-[#d0d1cc] hover:border-[#18191b] cursor-pointer whitespace-nowrap"
              >
                Session: {{ api.demoUsername() }}
              </button>
            } @else if (reviewAccessRequired()) {
              <a href="/_preview/login" class="min-h-11 inline-flex items-center text-xs font-semibold underline">
                Reviewer sign-in
              </a>
            } @else {
              <button
                type="button"
                (click)="signInDemo()"
                class="min-h-11 px-3 py-1.5 rounded text-xs font-semibold bg-[#c2501b] text-[#ffffff] hover:bg-[#a54114] transition-colors cursor-pointer whitespace-nowrap"
              >
                Reviewer access
              </button>
            }
          </div>
        </div>

        <nav class="flex md:hidden border-t border-[#d0d1cc] bg-[#f8f8f6] overflow-x-auto" aria-label="Mobile sections">
          <a routerLink="/" [routerLinkActiveOptions]="{ exact: true }"
            routerLinkActive="!text-[#c2501b] bg-[#ffffff]"
            class="px-3 py-2.5 text-xs font-semibold text-[#55585e] whitespace-nowrap">
            Status
          </a>
          <a
            routerLink="/war-room"
            routerLinkActive="!text-[#c2501b] bg-[#ffffff]"
            class="px-3 py-2.5 text-xs font-semibold text-[#55585e] whitespace-nowrap"
            >Simulation lab</a
          >
            @if (api.demoToken()) {
          <a
            routerLink="/commander"
            routerLinkActive="!text-[#c2501b] bg-[#ffffff]"
            class="px-3 py-2.5 text-xs font-semibold text-[#55585e] whitespace-nowrap"
            >AI triage</a
          >
            }
            @if (api.demoToken()) {
          <a
            routerLink="/logs"
            routerLinkActive="!text-[#c2501b] bg-[#ffffff]"
            class="px-3 py-2.5 text-xs font-semibold text-[#55585e] whitespace-nowrap"
            >Logs &amp; traces</a
          >
            }
          <a
            routerLink="/slos"
            routerLinkActive="!text-[#c2501b] bg-[#ffffff]"
            class="px-3 py-2.5 text-xs font-semibold text-[#55585e] whitespace-nowrap"
            >Service reliability</a
          >
        </nav>
        @if (sessionError()) {
          <p role="status" class="px-4 py-2 text-sm">Could not open the SRE session. Try again shortly.</p>
        }
      </header>

      <main class="flex-1 max-w-[1440px] w-full mx-auto px-4 py-5">
        <router-outlet />
      </main>

      <footer class="bg-[#18191b] text-[#d0d1cc] py-3 px-4 text-xs">
        <div class="max-w-[1440px] mx-auto flex flex-wrap items-center justify-between gap-2">
          <span>OpsRadar — Distributed OpenTelemetry Mesh, DuckDB SQL Sandbox &amp; AI Incident Commander</span>
          <span class="font-mono-num text-[#e4e4e0]">Spring Boot 3.5 · FastAPI · PostgreSQL 16 · Redis 7</span>
        </div>
      </footer>
    </div>
  `,
})
export class AppComponent {
  readonly api = inject(OpsApiService);

  readonly reviewAccessRequired = signal(false);
  readonly sessionError = signal(false);

  async signInDemo(): Promise<void> {
    try {
      await this.api.ensureDemoAuth();
    } catch (error) {
      this.reviewAccessRequired.set(error instanceof HttpErrorResponse && [401, 403].includes(error.status));
      this.sessionError.set(!this.reviewAccessRequired());
    }
  }

  async refreshSession(): Promise<void> {
    try {
      await this.api.refreshDemoAuth();
    } catch {
      // Ignore offline unit-test noise
    }
  }
}
