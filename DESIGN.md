# OpsRadar + AI Incident Commander — Design System (`DESIGN.md`)

> Mode: **Operate** (OLED Obsidian SRE War-Room & Signal Operations Console)
> Deliberately high-contrast dark tactical terminal distinct from `CryptoPulse` (blue fintech), `DataAtlas` (navy/teal GIS), and `F1 Race Control` (daylight Swiss racing paper).

## 1. Visual World & Palette

**Physical Scene:** On-call Site Reliability Engineer responding to a PagerDuty/OTel cascade inside an obsidian telemetry war-room under low-glare lighting.

| Token | Value | Role |
| :--- | :--- | :--- |
| `--bg-canvas` | `#090B0E` | Pure obsidian terminal ground |
| `--bg-surface` | `#101419` | Primary war-room panels, trace waterfalls, log tables |
| `--bg-well` | `#161C24` | Elevated selectors, command wells, table headers |
| `--border-hairline` | `#242D3A` | 1px crisp structural hairlines (no gradient borders) |
| `--text-primary` | `#F3F5F7` | High-legibility phosphor white ink |
| `--text-muted` | `#94A3B8` | Slate secondary annotations (>= 6.5:1 contrast on `#101419`) |
| `--accent-amber` | `#F59E0B` | Primary CTA, AI Commander trigger, SLO burn warning |
| `--on-amber` | `#090B0E` | Carbon text on amber CTA (> 10:1 WCAG AAA contrast) |
| `--signal-healthy` | `#10B981` | Operational service / passed SLO check |
| `--signal-critical` | `#EF4444` | SEV-1 outage, elevated 5xx, error span marker |

## 2. Typography

- **Headings, Navigation & Controls:** `Public Sans` (`400`, `500`, `600`, `700`).
- **Telemetry / IDs / Latencies (`tabular-nums`):** `JetBrains Mono` strictly reserved for `trace_id`, latency `p99`, HTTP codes, SQL queries, and log payloads.

## 3. Structural & Craft Floor Rules

- Signature interaction: Live HTML5 Canvas **6-Service Dependency Topology Map** with animated error/healthy pulse traffic edges + click-to-isolate service cascade.
- Zero gradient text, zero blur glassmorphism, zero left-edge colored stripes (`border-l-4`), zero emoji icons, zero eyebrow micro-kickers above headings.
- Strict WCAG focus rings (`#F59E0B`), custom obsidian scrollbars, `::selection` in amber/obsidian, and `prefers-reduced-motion: reduce` support.
