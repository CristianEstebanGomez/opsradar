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
    <div class="w-full rounded border border-[#242d3a] bg-[#090b0e] overflow-hidden">
      <canvas
        #canvasRef
        class="block w-full cursor-pointer"
        style="height: 310px"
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
  private boxes: Array<{ service: string; x1: number; y1: number; x2: number; y2: number }> = [];

  ngAfterViewInit(): void {
    this.resizeObserver = new ResizeObserver(() => this.draw());
    this.resizeObserver.observe(this.canvasRef.nativeElement);
    this.draw();
  }

  ngOnChanges(): void {
    this.draw();
  }

  ngOnDestroy(): void {
    this.resizeObserver?.disconnect();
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
    const height = canvas.clientHeight || 310;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    ctx.fillStyle = '#090b0e';
    ctx.fillRect(0, 0, width, height);

    // Subtle tactical radar coordinate lines
    ctx.strokeStyle = '#151b23';
    ctx.lineWidth = 1;
    for (let x = 28; x < width; x += 36) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
      ctx.stroke();
    }
    for (let y = 28; y < height; y += 36) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }

    if (this.nodes.length === 0) {
      ctx.fillStyle = '#94a3b8';
      ctx.font = '500 13px "Public Sans", sans-serif';
      ctx.fillText('Connecting to OTel service mesh...', 20, 34);
      return;
    }

    const compact = width < 520;
    const boxW = compact ? Math.max(132, (width - 36) / 2) : 138;
    const boxH = compact ? 52 : 54;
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
      const rowCenters = [56, 154, 252];
      for (const n of this.nodes) {
        const [col, row] = mobileSlots[n.service] ?? [0, 0];
        posMap.set(n.service, { cx: col === 0 ? colLeft : colRight, cy: rowCenters[row] });
      }
    } else {
      const padX = boxW * 0.56;
      const padY = boxH * 0.65;
      for (const n of this.nodes) {
        const cx = padX + n.x * (width - padX * 2);
        const cy = padY + n.y * (height - padY * 2);
        posMap.set(n.service, { cx, cy });
      }
    }

    const statusColor = (st: string): string => {
      if (st === 'CRITICAL') return '#ef4444';
      if (st === 'DEGRADED') return '#f59e0b';
      return '#10b981';
    };

    // Draw directional dependency edges
    for (const e of this.edges) {
      const a = posMap.get(e.source);
      const b = posMap.get(e.target);
      if (!a || !b) continue;
      const col = statusColor(e.status);
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(a.cx, a.cy);
      ctx.lineTo(b.cx, b.cy);
      ctx.strokeStyle = col;
      ctx.lineWidth = e.status === 'HEALTHY' ? 1.5 : 2.5;
      if (e.status === 'CRITICAL') {
        ctx.setLineDash([6, 4]);
      }
      ctx.globalAlpha = e.status === 'HEALTHY' ? 0.45 : 0.92;
      ctx.stroke();
      ctx.restore();
    }

    // Draw tactical service node rectangles
    this.boxes = [];
    for (const n of this.nodes) {
      const p = posMap.get(n.service)!;
      const x1 = p.cx - boxW / 2;
      const y1 = p.cy - boxH / 2;
      this.boxes.push({ service: n.service, x1, y1, x2: x1 + boxW, y2: y1 + boxH });

      const selected = n.service === this.selectedService;
      const borderCol = selected ? '#f59e0b' : statusColor(n.status);

      ctx.fillStyle = selected ? '#161c24' : '#101419';
      ctx.strokeStyle = borderCol;
      ctx.lineWidth = selected ? 2.2 : 1.3;
      ctx.beginPath();
      ctx.roundRect(x1, y1, boxW, boxH, 4);
      ctx.fill();
      ctx.stroke();

      // Status dot & service name
      ctx.fillStyle = statusColor(n.status);
      ctx.beginPath();
      ctx.arc(x1 + 11, y1 + 15, 3.8, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#f3f5f7';
      ctx.font = compact ? '600 11px "Public Sans", sans-serif' : '600 12px "Public Sans", sans-serif';
      ctx.fillText(n.service, x1 + 20, y1 + 18.5);

      ctx.fillStyle = n.status === 'CRITICAL' ? '#fca5a5' : '#94a3b8';
      ctx.font = compact ? '500 10px "JetBrains Mono", monospace' : '500 10.5px "JetBrains Mono", monospace';
      ctx.fillText(`${Math.round(n.p99_ms)}ms · ${n.error_rate_pct.toFixed(1)}%`, x1 + 10, y1 + boxH - 12);
    }
  }
}
