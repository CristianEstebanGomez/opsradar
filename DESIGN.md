# OpsRadar + AI Incident Commander — Design System (`DESIGN.md`)

> Aesthetic Direction: **Industrial Steel & Safety Vermilion Engineering Desk** (derived from `taste-skill` `steel-orange` palette + `ibm-plex` typography + `impeccable` Operate surface conventions).
> Deliberately light matte engineering workspace contrasting sharply against pitch-black AI dashboard clichés and against sibling portfolio projects (`CryptoPulse` dark blue fintech, `DataAtlas` navy/teal GIS, `F1 Race Control` warm racing paper `#F4F3EF` + crimson `#DC0000` condensed motorsport display).

## 1. Visual World & Palette

**Physical Scene:** Precision reliability engineering desk and distributed systems schematic workbench — matte brushed aluminum surfaces, high-contrast carbon ink drafting typography, and international safety vermilion reserved strictly for active intervention controls.

| Token | Value | Role |
| :--- | :--- | :--- |
| `--bg-canvas` | `#EEEEEC` | Matte brushed steel workspace ground |
| `--bg-surface` | `#FFFFFF` | Elevated precision sheets, incident case files, waterfalls |
| `--bg-well` | `#E4E4E0` | Recessed aluminum wells, control bars, table headers |
| `--bg-ink-band` | `#18191B` | High-contrast graphite anchor band for postmortem preview & footer |
| `--border-hairline` | `#D0D1CC` | 1px sharp engineering drafting hairlines (zero neon glow) |
| `--text-primary` | `#18191B` | Deep carbon ink (> 14:1 contrast on `#FFFFFF`) |
| `--text-muted` | `#55585E` | Architectural slate secondary annotations (> 6.2:1 contrast) |
| `--accent-vermilion` | `#C2501B` | Primary CTA button, active command trigger, focus ring (`#FFFFFF` ink > 5.1:1) |
| `--signal-healthy` | `#157F56` | Pine green operational healthy signal |
| `--signal-warn` | `#B45309` | Ochre degraded / elevated p99 caution |
| `--signal-critical` | `#C81E1E` | True simulated outage crimson (only surfaced when fault is active) |

## 2. Typography

- **UI, Headings & Navigation:** `IBM Plex Sans` (`400`, `500`, `600`, tight `-0.02em` heading tracking).
- **Telemetry, Trace IDs, Latencies & SQL (`tabular-nums`):** `IBM Plex Mono` (`400`, `500`, `600`).

## 3. Structural & Craft Rules

- Signature visual element: Live schematic **6-Service Dependency Topology Canvas** on millimeter drafting grid (`#F8F8F6`) with animated request traffic pulses, directional arrowheads, and click-to-isolate service metrics.
- AI Commander puts the active incident and status in the header, with case details, remediation and the audit timeline together. The main pane gives the question and its answer the most space, with trace evidence and SQL verification available from the analysis. Provider settings open on demand. Loading feedback follows the request lifecycle.
- Zero AI clichés: zero pitch-black gradients, zero glassmorphism blur, zero left-edge colored stripes (`border-l-4`), zero emoji icons, zero HTTP 4xx console errors during normal UI testing.
