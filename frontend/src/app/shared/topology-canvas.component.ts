import {
  AfterViewInit,
  Component,
  ElementRef,
  EventEmitter,
  Input,
  OnChanges,
  OnDestroy,
  Output,
  ViewChild,
} from '@angular/core';
import { ServiceEdge, ServiceNode } from '../core/models';

@Component({
  selector: 'app-topology-canvas',
  standalone: true,
  template: `
    <div class="w-full rounded border border-[#d0d1cc] bg-[#f8f8f6] overflow-hidden relative">
      <canvas
        #canvasRef
        class="block w-full cursor-pointer"
        style="height: 325px"
        (click)="onCanvasClick($event)"
      ></canvas>
    </div>
  `,
})
export class TopologyCanvasComponent implements AfterViewInit, OnChanges, OnDestroy {
  @ViewChild('canvasRef', { static: true }) canvasRef!: ElementRef<HTMLCanvasElement>;

  @Input() nodes: ServiceNode[] = [];
  @Input() edges: ServiceEdge[] = [];
  @Input() selectedService: string = 'postgres-primary';
  @Output() serviceSelected = new EventEmitter<string>();

  private resizeObserver: ResizeObserver | null = null;
  private rafId: number | null = null;
  private pulsePhase = 0;
  private boxes: Array<{ service: string; x1: number; y1: number; x2: number; y2: number }> = [];

  ngAfterViewInit(): void {
    this.resizeObserver = new ResizeObserver(() => this.draw());
    this.resizeObserver.observe(this.canvasRef.nativeElement);
    this.draw();
    this.startPulseLoop();
  }

  ngOnChanges(): void {
    this.draw();
  }

  ngOnDestroy(): void {
    this.resizeObserver?.disconnect();
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private startPulseLoop(): void {
    const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduced) return;

    let last = performance.now();
    const tick = (now: number) => {
      if (now - last >= 45) {
        this.pulsePhase = (this.pulsePhase + 0.018) % 1;
        this.draw();
        last = now;
      }
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  onCanvasClick(ev: MouseEvent): void {
    const rect = this.canvasRef.nativeElement.getBoundingClientRect();
    const mx = ev.clientX - rect.left;
    const my = ev.clientY - rect.top;
    const hit = this.boxes.find((b) => mx >= b.x1 && mx <= b.x2 && my >= b.y1 && my <= b.y2);
    if (hit) {
      this.serviceSelected.emit(hit.service);
    }
  }

  private draw(): void {
    const canvas = this.canvasRef?.nativeElement;
    if (!canvas) return;
    const width = canvas.clientWidth || 640;
    const height = canvas.clientHeight || 325;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Matte drafting paper background
    ctx.fillStyle = '#f8f8f6';
    ctx.fillRect(0, 0, width, height);

    // Architectural drafting coordinate grid
    ctx.strokeStyle = '#ecece7';
    ctx.lineWidth = 1;
    for (let x = 24; x < width; x += 28) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
      ctx.stroke();
    }
    for (let y = 24; y < height; y += 28) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }

    if (this.nodes.length === 0) {
      ctx.fillStyle = '#55585e';
      ctx.font = '500 13px "IBM Plex Sans", sans-serif';
      ctx.fillText('Initializing OpenTelemetry dependency schematic...', 20, 34);
      return;
    }

    const compact = width < 540;
    const boxW = compact ? Math.max(134, (width - 36) / 2) : 146;
    const boxH = compact ? 56 : 58;
    const posMap = new Map<string, { cx: number; cy: number }>();

    if (compact) {
      const mobileSlots: Record<string, [number, number]> = {
        'api-gateway': [0, 0],
        'auth-service': [1, 0],
        'checkout-api': [0, 1],
        'redis-cache': [1, 1],
        'payment-worker': [0, 2],
        'postgres-primary': [1, 2],
      };
      const colLeft = 12 + boxW / 2;
      const colRight = width - 12 - boxW / 2;
      const rowCenters = [58, 162, 266];
      for (const n of this.nodes) {
        const [col, row] = mobileSlots[n.service] ?? [0, 0];
        posMap.set(n.service, { cx: col === 0 ? colLeft : colRight, cy: rowCenters[row] });
      }
    } else {
      const padX = boxW * 0.57;
      const padY = boxH * 0.68;
      for (const n of this.nodes) {
        const cx = padX + n.x * (width - padX * 2);
        const cy = padY + n.y * (height - padY * 2);
        posMap.set(n.service, { cx, cy });
      }
    }

    const statusColor = (st: string): string => {
      if (st === 'CRITICAL') return '#c81e1e';
      if (st === 'DEGRADED') return '#b45309';
      return '#157f56';
    };

    // Draw smooth curved Bezier edges with directional signal packets
    for (let i = 0; i < this.edges.length; i++) {
      const e = this.edges[i];
      const a = posMap.get(e.source);
      const b = posMap.get(e.target);
      if (!a || !b) continue;

      const midX = (a.cx + b.cx) / 2;
      const curveOffset = Math.abs(a.cy - b.cy) < 25 ? -18 : (a.cy < b.cy ? -14 : 14);
      const ctrlX = midX;
      const ctrlY = (a.cy + b.cy) / 2 + curveOffset;
      const col = e.status === 'HEALTHY' ? '#9fa39c' : statusColor(e.status);

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(a.cx, a.cy);
      ctx.quadraticCurveTo(ctrlX, ctrlY, b.cx, b.cy);
      ctx.strokeStyle = col;
      ctx.lineWidth = e.status === 'HEALTHY' ? 1.4 : 2.3;
      if (e.status === 'CRITICAL') {
        ctx.setLineDash([5, 4]);
      }
      ctx.globalAlpha = e.status === 'HEALTHY' ? 0.65 : 0.9;
      ctx.stroke();

      // Animated signal pulse packet along Bezier curve
      const t = (this.pulsePhase + i * 0.14) % 1;
      const inv = 1 - t;
      const px = inv * inv * a.cx + 2 * inv * t * ctrlX + t * t * b.cx;
      const py = inv * inv * a.cy + 2 * inv * t * ctrlY + t * t * b.cy;
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
      ctx.fillStyle = e.status === 'HEALTHY' ? '#157f56' : statusColor(e.status);
      ctx.beginPath();
      ctx.arc(px, py, e.status === 'HEALTHY' ? 2.6 : 3.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Draw crisp matte-white service instrument plates
    this.boxes = [];
    for (const n of this.nodes) {
      const p = posMap.get(n.service)!;
      const x1 = p.cx - boxW / 2;
      const y1 = p.cy - boxH / 2;
      this.boxes.push({ service: n.service, x1, y1, x2: x1 + boxW, y2: y1 + boxH });

      const selected = n.service === this.selectedService;
      const stCol = statusColor(n.status);
      const borderCol = selected ? '#c2501b' : n.status === 'CRITICAL' ? '#c81e1e' : '#c6c7c1';

      // Crisp micro shadow for elevation above drafting ground
      ctx.save();
      ctx.fillStyle = 'rgba(24, 25, 27, 0.05)';
      ctx.beginPath();
      ctx.roundRect(x1 + 1, y1 + 2, boxW, boxH, 4);
      ctx.fill();

      ctx.fillStyle = selected ? '#fffbf8' : '#ffffff';
      ctx.strokeStyle = borderCol;
      ctx.lineWidth = selected ? 2 : 1.1;
      ctx.beginPath();
      ctx.roundRect(x1, y1, boxW, boxH, 4);
      ctx.fill();
      ctx.stroke();

      // Top instrumentation bar (horizontal bar on top of plate)
      ctx.fillStyle = stCol;
      ctx.fillRect(x1 + 1, y1 + 1, boxW - 2, 3);
      ctx.restore();

      // Layer tag pill (top-right inside node)
      ctx.fillStyle = '#55585e';
      ctx.font = '600 8.5px "IBM Plex Mono", monospace';
      const layerTag = n.layer.toUpperCase();
      const tagW = ctx.measureText(layerTag).width;
      ctx.fillText(layerTag, x1 + boxW - tagW - 8, y1 + 16);

      // Service name
      ctx.fillStyle = '#18191b';
      ctx.font = compact ? '600 10.5px "IBM Plex Sans", sans-serif' : '600 11.5px "IBM Plex Sans", sans-serif';
      ctx.fillText(n.service, x1 + 9, y1 + 23);

      // Latency & Error telemetry readout
      ctx.fillStyle = n.status === 'CRITICAL' ? '#c81e1e' : n.status === 'DEGRADED' ? '#b45309' : '#55585e';
      ctx.font = compact ? '500 10px "IBM Plex Mono", monospace' : '500 10.5px "IBM Plex Mono", monospace';
      ctx.fillText(`${Math.round(n.p99_ms)}ms · ${n.error_rate_pct.toFixed(1)}% err`, x1 + 9, y1 + boxH - 11);
    }
  }
}
