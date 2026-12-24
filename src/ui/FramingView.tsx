// 模擬取景 canvas: terrain skyline, grid, galactic plane, target track, bodies, landmarks and the
// lens frame, in a rectilinear projection 1.25x wider than the frame. Drag to turn the camera (no roll).
import { useEffect, useRef, useState } from 'react';
import type { HorizontalPos } from '../core/types';
import { fieldOfViewDeg, projectDir, type Lens, type ViewDir } from '../core/view/lens';
import { occlusion, type LandmarkInView, type Occlusion, type SiteInView } from '../core/view/sky';
import type { Skyline } from '../core/view/skyline';

/** The view shows this much more than the frame on each side, in the image plane. */
export const VIEW_MARGIN = 1.25;
export const VIEW_ALT_MIN_DEG = -45;
export const VIEW_ALT_MAX_DEG = 80;
/** Track points below this altitude are not drawn. */
const TRACK_MIN_ALT_DEG = -5;

const D2R = Math.PI / 180;
const R2D = 180 / Math.PI;
const SAT_TRACK_MAX_POINTS = 400;
const wrap180 = (d: number) => ((((d + 180) % 360) + 360) % 360) - 180;
const wrap360 = (d: number) => ((d % 360) + 360) % 360;

export interface SkyMarker {
  label: string;
  pos: HorizontalPos;
  color: string;
}
export interface TrackPoint {
  pos: HorizontalPos;
  /** Hour label (UTC+8) on whole hours, else null. */
  hourLabel: string | null;
}

/** A satellite crossing found by 長曝衛星檢查: its path through the frame, labelled at the entry. */
export interface SatTrack {
  label: string;
  points: HorizontalPos[];
}

export interface FramingViewProps {
  view: ViewDir;
  lens: Lens;
  skyline: Skyline | null;
  markers: SkyMarker[];
  plane: HorizontalPos[];
  track: TrackPoint[];
  trackLabel: string;
  landmarks: LandmarkInView[];
  selected: (SiteInView & { name: string }) | null;
  /** Grid every 2° instead of 10° (long lenses). */
  fineGrid: boolean;
  satTracks?: SatTrack[];
  onViewChange(v: ViewDir): void;
}

type Pt = { x: number; y: number };

export function FramingView(props: FramingViewProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const drag = useRef<{ x: number; y: number; view: ViewDir; degPerPx: number } | null>(null);
  const scaleRef = useRef(1);

  useEffect(() => {
    const el = wrapRef.current!;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || size.w === 0 || size.h === 0) return;
    // Coalesce redraws (dragging, timeline) into one per animation frame.
    const id = requestAnimationFrame(() => {
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.round(size.w * dpr);
      canvas.height = Math.round(size.h * dpr);
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      scaleRef.current = draw(ctx, size.w, size.h, props);
    });
    return () => cancelAnimationFrame(id);
  });

  const onPointerDown = (e: React.PointerEvent) => {
    (e.target as Element).setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, view: props.view, degPerPx: R2D / scaleRef.current };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    // Content follows the pointer: dragging right turns the camera left (smaller azimuth).
    const cosAlt = Math.max(0.3, Math.cos(d.view.altitudeDeg * D2R));
    props.onViewChange({
      azimuthDeg: wrap360(d.view.azimuthDeg - ((e.clientX - d.x) * d.degPerPx) / cosAlt),
      altitudeDeg: Math.min(VIEW_ALT_MAX_DEG, Math.max(VIEW_ALT_MIN_DEG, d.view.altitudeDeg + (e.clientY - d.y) * d.degPerPx)),
    });
  };
  const onPointerUp = () => (drag.current = null);

  return (
    <div ref={wrapRef} className="framing-canvas">
      <canvas
        ref={canvasRef}
        style={{ width: size.w, height: size.h }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        aria-label="模擬取景畫面，拖曳可改變方向"
      />
    </div>
  );
}

/** Draws everything; returns the image scale in CSS px per tangent unit. */
function draw(ctx: CanvasRenderingContext2D, W: number, H: number, p: FramingViewProps): number {
  const fov = fieldOfViewDeg(p.lens);
  const tx = Math.tan((fov.horizontalDeg / 2) * D2R);
  const ty = Math.tan((fov.verticalDeg / 2) * D2R);
  const scale = Math.min(W / (2 * VIEW_MARGIN * tx), H / (2 * VIEW_MARGIN * ty));
  const cx = W / 2, cy = H / 2;
  const toPx = (d: HorizontalPos): Pt | null => {
    const q = projectDir(p.view, d);
    return q ? { x: cx + q.x * scale, y: cy - q.y * scale } : null;
  };
  const inCanvas = (q: Pt | null) => !!q && q.x >= 0 && q.x <= W && q.y >= 0 && q.y <= H;

  drawBackground(ctx, W, H, p, scale);

  const occ = (d: HorizontalPos): Occlusion => (p.skyline ? occlusion(d, p.skyline) : 'unknown');

  // ---- Grid ----
  const range = visibleRange(p.view, W, H, scale);
  const step = p.fineGrid ? 2 : 10;
  ctx.font = '11px system-ui, sans-serif';
  ctx.lineWidth = 1;
  for (let a = Math.ceil(range.minAlt / step) * step; a <= range.maxAlt; a += step) {
    if (Math.abs(a) >= 90) continue;
    const pts: Pt[] = [];
    const line: (Pt | null)[] = [];
    for (let d = range.minDAz; d <= range.maxDAz + 1e-9; d += step / 8) {
      const q = toPx({ azimuthDeg: wrap360(p.view.azimuthDeg + d), altitudeDeg: a });
      line.push(q);
      if (q && inCanvas(q)) pts.push(q);
    }
    ctx.strokeStyle = a === 0 ? 'rgba(255,255,255,0.45)' : 'rgba(255,255,255,0.16)';
    strokeRuns(ctx, line.map((q) => ({ q, style: 'clear' as Occlusion })), W);
    if (pts.length) label(ctx, `${a}°`, pts[0].x + 3, pts[0].y - 3, 'rgba(255,255,255,0.7)');
  }
  const a0 = p.view.azimuthDeg + range.minDAz, a1 = p.view.azimuthDeg + range.maxDAz;
  for (let a = Math.ceil(a0 / step) * step; a <= a1; a += step) {
    const line: (Pt | null)[] = [];
    let low: Pt | null = null;
    for (let alt = Math.max(range.minAlt, -89.5); alt <= Math.min(range.maxAlt, 89.5); alt += step / 8) {
      const q = toPx({ azimuthDeg: wrap360(a), altitudeDeg: alt });
      line.push(q);
      if (q && inCanvas(q) && (!low || q.y > low.y)) low = q;
    }
    ctx.strokeStyle = 'rgba(255,255,255,0.16)';
    strokeRuns(ctx, line.map((q) => ({ q, style: 'clear' as Occlusion })), W);
    if (low) label(ctx, azText(wrap360(a)), low.x + 3, Math.min(low.y, H - 4), 'rgba(255,255,255,0.7)');
  }

  // ---- Galactic plane ----
  if (p.plane.length) {
    const ring = [...p.plane, p.plane[0]];
    ctx.strokeStyle = 'rgba(190,160,255,0.9)';
    ctx.lineWidth = 2;
    strokeRuns(ctx, subdivide(ring, 4).map((d) => ({ q: toPx(d), style: occ(d) })), W);
  }

  // ---- Target track ----
  ctx.strokeStyle = 'rgba(255,209,102,0.95)';
  ctx.lineWidth = 2;
  for (let i = 0; i + 1 < p.track.length; i++) {
    const s = p.track[i].pos, e = p.track[i + 1].pos;
    if (s.altitudeDeg < TRACK_MIN_ALT_DEG || e.altitudeDeg < TRACK_MIN_ALT_DEG) continue;
    strokeRuns(ctx, subdivide([s, e], 5).map((d) => ({ q: toPx(d), style: occ(d) })), W);
  }
  for (const t of p.track) {
    if (!t.hourLabel || t.pos.altitudeDeg < TRACK_MIN_ALT_DEG) continue;
    const q = toPx(t.pos);
    if (!inCanvas(q)) continue;
    ctx.globalAlpha = occ(t.pos) === 'clear' ? 1 : 0.5;
    ctx.fillStyle = 'rgb(255,209,102)';
    ctx.beginPath();
    ctx.arc(q!.x, q!.y, 2.5, 0, 2 * Math.PI);
    ctx.fill();
    label(ctx, t.hourLabel, q!.x + 4, q!.y + 12, 'rgb(255,209,102)');
    ctx.globalAlpha = 1;
  }

  // ---- Satellites crossing the frame (長曝衛星檢查) ----
  ctx.strokeStyle = 'rgba(77,208,225,0.95)';
  ctx.fillStyle = 'rgb(77,208,225)';
  ctx.lineWidth = 2;
  for (const t of p.satTracks ?? []) {
    // About one point a second; a few hundred are enough to draw a path within one frame.
    const k = Math.max(1, Math.ceil(t.points.length / SAT_TRACK_MAX_POINTS));
    const pts = t.points.filter((_, i) => i % k === 0 || i === t.points.length - 1).map(toPx);
    strokeRuns(ctx, pts.map((q) => ({ q, style: 'clear' as Occlusion })), W);
    const first = pts.find(inCanvas);
    if (!first) continue;
    ctx.beginPath();
    ctx.arc(first.x, first.y, 2.5, 0, 2 * Math.PI);
    ctx.fill();
    label(ctx, t.label, first.x + 4, first.y - 4, 'rgb(77,208,225)');
  }

  // ---- Landmarks ----
  const taken: { x0: number; y0: number; x1: number; y1: number }[] = [];
  const place = (text: string, x: number, y: number) => {
    const w = ctx.measureText(text).width;
    const box = { x0: x, y0: y - 11, x1: x + w, y1: y + 2 };
    if (taken.some((b) => b.x0 < box.x1 && box.x0 < b.x1 && b.y0 < box.y1 && box.y0 < b.y1)) return false;
    taken.push(box);
    return true;
  };
  if (p.selected) {
    const q = toPx({ azimuthDeg: p.selected.azimuthDeg, altitudeDeg: p.selected.elevationDeg });
    if (inCanvas(q)) {
      ctx.strokeStyle = '#ff4fd8';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(q!.x, q!.y, 7, 0, 2 * Math.PI);
      ctx.stroke();
      const note = p.selected.status === 'hidden' ? '（被地形擋住）' : p.selected.status === 'unknown' ? '（無法判定）' : '';
      const text = `${p.selected.name} ${p.selected.elevationDeg.toFixed(2)}°${note}`;
      ctx.font = 'bold 12px system-ui, sans-serif';
      place(text, q!.x + 10, q!.y - 8);
      label(ctx, text, q!.x + 10, q!.y - 8, '#ff9cea');
      ctx.font = '11px system-ui, sans-serif';
    }
  }
  const byDistance = [...p.landmarks].filter((l) => l.status === 'clear').sort((a, b) => a.distanceM - b.distanceM);
  for (const l of byDistance) {
    const q = toPx({ azimuthDeg: l.azimuthDeg, altitudeDeg: l.elevationDeg });
    if (!inCanvas(q)) continue;
    ctx.fillStyle = '#e6edf3';
    ctx.beginPath();
    ctx.moveTo(q!.x, q!.y - 5);
    ctx.lineTo(q!.x - 4, q!.y + 2);
    ctx.lineTo(q!.x + 4, q!.y + 2);
    ctx.closePath();
    ctx.fill();
    if (place(l.landmark.name, q!.x + 5, q!.y - 5)) label(ctx, l.landmark.name, q!.x + 5, q!.y - 5, '#e6edf3');
  }

  // ---- Bodies ----
  for (const m of p.markers) {
    const q = toPx(m.pos);
    if (!inCanvas(q)) continue;
    const o = occ(m.pos);
    ctx.lineWidth = 2;
    ctx.strokeStyle = m.color;
    ctx.fillStyle = m.color;
    ctx.globalAlpha = o === 'clear' ? 1 : 0.55;
    ctx.setLineDash(o === 'clear' ? [] : [3, 3]);
    ctx.beginPath();
    ctx.arc(q!.x, q!.y, 6, 0, 2 * Math.PI);
    if (o === 'clear') ctx.fill();
    else ctx.stroke();
    ctx.setLineDash([]);
    const note = o === 'hidden' ? '（被山擋住）' : o === 'unknown' ? '（無法判定）' : '';
    label(ctx, `${m.label}${note}`, q!.x + 9, q!.y + 4, m.color);
    ctx.globalAlpha = 1;
  }

  // ---- Frame ----
  const fx = tx * scale, fy = ty * scale;
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath();
  ctx.rect(0, 0, W, H);
  ctx.rect(cx - fx, cy - fy, 2 * fx, 2 * fy);
  ctx.fill('evenodd');
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(cx - fx, cy - fy, 2 * fx, 2 * fy);
  label(
    ctx,
    `${fov.horizontalDeg.toFixed(1)}° × ${fov.verticalDeg.toFixed(1)}°・方位 ${p.view.azimuthDeg.toFixed(1)}°・仰角 ${p.view.altitudeDeg.toFixed(1)}°・軌跡：${p.trackLabel}`,
    cx - fx + 4,
    cy - fy + 14,
    '#ffffff',
  );
  if (!p.skyline) label(ctx, '地形尚未算好：斜線區域的地形未知', 8, H - 8, '#ffb4a8');
  return scale;
}

/** tan(skyline angle) per ray, so the per-pixel test needs no second atan2. */
const tanCache = new WeakMap<Skyline, Float32Array>();
function tanSkyline(s: Skyline): Float32Array {
  let t = tanCache.get(s);
  if (!t) {
    t = s.angleDeg.map((a) => Math.tan(a * D2R));
    tanCache.set(s, t);
  }
  return t;
}

const TAN_60 = Math.sqrt(3);

/**
 * Sky, terrain and missing-terrain hatching, per CSS pixel by inverse projection. A pixel is terrain when
 * its direction's tangent of altitude is below the skyline's (linear between the two neighbouring rays).
 */
function drawBackground(ctx: CanvasRenderingContext2D, W: number, H: number, p: FramingViewProps, scale: number) {
  const w = Math.max(1, Math.round(W)), h = Math.max(1, Math.round(H));
  const img = new ImageData(w, h);
  const data = img.data;
  const az0 = p.view.azimuthDeg * D2R, alt0 = p.view.altitudeDeg * D2R;
  const f0 = Math.cos(alt0) * Math.sin(az0), f1 = Math.cos(alt0) * Math.cos(az0), f2 = Math.sin(alt0);
  const r0 = Math.cos(az0), r1 = -Math.sin(az0);
  const u0 = -Math.sin(alt0) * Math.sin(az0), u1 = -Math.sin(alt0) * Math.cos(az0), u2 = Math.cos(alt0);
  // Per column: forward + x·right (right has no vertical part).
  const bx = new Float64Array(w), by = new Float64Array(w);
  for (let px = 0; px < w; px++) {
    const x = (px + 0.5 - w / 2) / scale;
    bx[px] = f0 + x * r0;
    by[px] = f1 + x * r1;
  }
  const sky = p.skyline;
  const tanSky = sky ? tanSkyline(sky) : null;
  const noData = sky?.noData;
  const n = sky ? sky.angleDeg.length : 0;
  const perRay = sky ? 1 / sky.azStepDeg : 0;
  for (let py = 0; py < h; py++) {
    const y = (h / 2 - py - 0.5) / scale;
    const yu0 = y * u0, yu1 = y * u1, vz = f2 + y * u2;
    for (let px = 0; px < w; px++) {
      const vx = bx[px] + yu0, vy = by[px] + yu1;
      const hor = Math.sqrt(vx * vx + vy * vy);
      let ground = false;
      let unknown = !sky;
      if (tanSky) {
        let az = Math.atan2(vx, vy) * R2D;
        if (az < 0) az += 360;
        const fr = az * perRay;
        let i = Math.floor(fr);
        const t = fr - i;
        if (i >= n) i -= n;
        const j = i + 1 === n ? 0 : i + 1;
        ground = vz < hor * (tanSky[i] * (1 - t) + tanSky[j] * t);
        unknown = !ground && (noData![i] === 1 || noData![j] === 1);
      }
      const k = (py * w + px) * 4;
      if (ground) {
        data[k] = 38;
        data[k + 1] = 44;
        data[k + 2] = 36;
      } else if (unknown && ((px + py) & 7) < 2) {
        data[k] = 150;
        data[k + 1] = 60;
        data[k + 2] = 55;
      } else {
        // Sky gradient from the horizon to 60° up.
        const tt = vz <= 0 ? 0 : vz >= hor * TAN_60 ? 1 : vz / (hor * TAN_60);
        data[k] = 30 - 22 * tt;
        data[k + 1] = 44 - 32 * tt;
        data[k + 2] = 74 - 46 * tt;
      }
      data[k + 3] = 255;
    }
  }
  const off = new OffscreenCanvas(w, h);
  off.getContext('2d')!.putImageData(img, 0, 0);
  ctx.drawImage(off, 0, 0, W, H);
}

/** Altitude and relative-azimuth range visible on the canvas, from points along its edges. */
function visibleRange(view: ViewDir, W: number, H: number, scale: number) {
  let minAlt = 90, maxAlt = -90, minDAz = 180, maxDAz = -180;
  const N = 24;
  const visit = (px: number, py: number) => {
    const x = (px - W / 2) / scale, y = (H / 2 - py) / scale;
    const az0 = view.azimuthDeg * D2R, alt0 = view.altitudeDeg * D2R;
    const vx = Math.cos(alt0) * Math.sin(az0) + x * Math.cos(az0) - y * Math.sin(alt0) * Math.sin(az0);
    const vy = Math.cos(alt0) * Math.cos(az0) - x * Math.sin(az0) - y * Math.sin(alt0) * Math.cos(az0);
    const vz = Math.sin(alt0) + y * Math.cos(alt0);
    const alt = Math.atan2(vz, Math.hypot(vx, vy)) * R2D;
    const dAz = wrap180(Math.atan2(vx, vy) * R2D - view.azimuthDeg);
    minAlt = Math.min(minAlt, alt);
    maxAlt = Math.max(maxAlt, alt);
    minDAz = Math.min(minDAz, dAz);
    maxDAz = Math.max(maxDAz, dAz);
  };
  for (let i = 0; i <= N; i++) {
    visit((W * i) / N, 0);
    visit((W * i) / N, H);
    visit(0, (H * i) / N);
    visit(W, (H * i) / N);
  }
  // A pole on the canvas: every azimuth is visible and the altitude range reaches it.
  const inside = (alt: number) => {
    const q = projectDir(view, { azimuthDeg: 0, altitudeDeg: alt });
    return !!q && Math.abs(q.x * scale) <= W / 2 && Math.abs(q.y * scale) <= H / 2;
  };
  if (inside(90)) maxAlt = 90;
  if (inside(-90)) minAlt = -90;
  if (inside(90) || inside(-90)) {
    minDAz = -180;
    maxDAz = 180;
  }
  return { minAlt, maxAlt, minDAz, maxDAz };
}

/** Linear subdivision in azimuth (wrap-aware) and altitude. */
function subdivide(pts: HorizontalPos[], n: number): HorizontalPos[] {
  const out: HorizontalPos[] = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], b = pts[i + 1];
    const dAz = wrap180(b.azimuthDeg - a.azimuthDeg);
    for (let k = 0; k < n; k++) {
      const t = k / n;
      out.push({ azimuthDeg: wrap360(a.azimuthDeg + dAz * t), altitudeDeg: a.altitudeDeg + (b.altitudeDeg - a.altitudeDeg) * t });
    }
  }
  if (pts.length) out.push(pts[pts.length - 1]);
  return out;
}

/**
 * Strokes consecutive points, styled by the occlusion of each segment's start; a segment is skipped when an
 * end is behind the camera or the two ends are more than half the canvas apart (wrap across the view).
 */
function strokeRuns(ctx: CanvasRenderingContext2D, pts: { q: Pt | null; style: Occlusion }[], W: number) {
  const alpha = ctx.globalAlpha;
  let i = 0;
  while (i + 1 < pts.length) {
    const s = pts[i];
    const ok = (a: Pt | null, b: Pt | null) => !!a && !!b && Math.hypot(a.x - b.x, a.y - b.y) < W / 2;
    if (!ok(s.q, pts[i + 1].q)) {
      i++;
      continue;
    }
    ctx.beginPath();
    ctx.moveTo(s.q!.x, s.q!.y);
    let j = i + 1;
    while (j < pts.length && ok(pts[j - 1].q, pts[j].q) && pts[j - 1].style === s.style) {
      ctx.lineTo(pts[j].q!.x, pts[j].q!.y);
      j++;
    }
    ctx.setLineDash(s.style === 'clear' ? [] : s.style === 'hidden' ? [6, 4] : [2, 3]);
    ctx.globalAlpha = s.style === 'clear' ? alpha : alpha * 0.45;
    ctx.stroke();
    i = Math.max(i + 1, j - 1);
  }
  ctx.setLineDash([]);
  ctx.globalAlpha = alpha;
}

function label(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, color: string) {
  ctx.save();
  ctx.setLineDash([]);
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(0,0,0,0.75)';
  ctx.strokeText(text, x, y);
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
  ctx.restore();
}

const DIR_TEXT: Record<number, string> = { 0: '北', 45: '東北', 90: '東', 135: '東南', 180: '南', 225: '西南', 270: '西', 315: '西北' };
const azText = (a: number) => {
  const r = Math.round(a) % 360;
  return DIR_TEXT[r] ? `${r}° ${DIR_TEXT[r]}` : `${r}°`;
};
