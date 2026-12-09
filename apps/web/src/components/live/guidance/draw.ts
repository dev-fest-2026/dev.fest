/**
 * Canvas 2D renderer for a guidance scene. No AI, no state: the same scene and view always draw the
 * same picture. Every stroke gets a dark halo so it stays visible on light and dark surfaces.
 */
import { boxPx, isDrawable, labelPos, toPx, turnsClockwise, type Px, type View } from './layout';
import type { Primitive, Scene, Tone } from './scene';

export const TONE_COLOR: Record<Tone, string> = {
  guide: '#29b6f6',
  wrong: '#ef5350',
  success: '#66bb6a',
  caution: '#ffca28',
};
const HALO = 'rgba(0,0,0,0.55)';

export type Ctx = Pick<
  CanvasRenderingContext2D,
  | 'save'
  | 'globalAlpha'
  | 'restore'
  | 'clearRect'
  | 'beginPath'
  | 'moveTo'
  | 'lineTo'
  | 'arc'
  | 'arcTo'
  | 'closePath'
  | 'stroke'
  | 'fill'
  | 'fillText'
  | 'measureText'
  | 'strokeStyle'
  | 'fillStyle'
  | 'lineWidth'
  | 'lineCap'
  | 'lineJoin'
  | 'font'
  | 'textBaseline'
>;

export function drawScene(ctx: Ctx, scene: Scene, view: View): void {
  ctx.clearRect(0, 0, view.width, view.height);
  const s = Math.max(view.width / 640, 0.5); // sizes are designed for a 640 px wide preview
  let badges = 0;
  for (const p of scene) {
    if (!isDrawable(p)) continue;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (p.kind !== 'badge' && p.alpha !== undefined) ctx.globalAlpha = p.alpha;
    if (p.kind === 'badge') drawBadge(ctx, p.text, p.tone, badges++, s, view);
    else drawPlaced(ctx, p, s, view);
    ctx.restore();
  }
}

function drawPlaced(ctx: Ctx, p: Exclude<Primitive, { kind: 'badge' }>, s: number, view: View): void {
  const color = TONE_COLOR[p.tone];
  let anchor: Px | null = null;
  switch (p.kind) {
    case 'region': {
      const r = boxPx(p.box, view);
      if (!r) return;
      halo(ctx, color, 2.5 * s, () => roundedRect(ctx, r.x, r.y, r.w, r.h, 6 * s));
      anchor = { x: r.x + r.w / 2, y: r.y };
      break;
    }
    case 'marker': {
      const c = toPx(p.at, view);
      halo(ctx, color, 2.5 * s, () => ctx.arc(c.x, c.y, 14 * s, 0, Math.PI * 2));
      ctx.beginPath();
      ctx.arc(c.x, c.y, 6 * s, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
      anchor = { x: c.x, y: c.y - 14 * s };
      break;
    }
    case 'arrow': {
      const a = toPx(p.from, view);
      const b = toPx(p.to, view);
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      if (len < 1) return;
      const ux = (b.x - a.x) / len;
      const uy = (b.y - a.y) / len;
      const head = Math.min(16 * s, len * 0.6);
      halo(ctx, color, 4 * s, () => {
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x - ux * head * 0.6, b.y - uy * head * 0.6);
      });
      arrowHead(ctx, b, ux, uy, head, color);
      anchor = { x: (a.x + b.x) / 2, y: Math.min(a.y, b.y) - 6 * s }; // above the middle of the arrow
      break;
    }
    case 'rotate': {
      const c = toPx(p.at, view);
      const r = (p.radius / 1000) * view.width;
      const cw = turnsClockwise(p.clockwise, view);
      const start = -Math.PI * 0.9;
      const end = cw ? start + Math.PI * 1.5 : start - Math.PI * 1.5;
      halo(ctx, color, 3.5 * s, () => ctx.arc(c.x, c.y, r, start, end, !cw));
      const tip = { x: c.x + r * Math.cos(end), y: c.y + r * Math.sin(end) };
      // Tangent at the end of the arc, in the direction of travel.
      const tx = cw ? -Math.sin(end) : Math.sin(end);
      const ty = cw ? Math.cos(end) : -Math.cos(end);
      arrowHead(ctx, tip, tx, ty, 14 * s, color);
      anchor = { x: c.x, y: c.y - r };
      break;
    }
  }
  if (p.label && anchor) drawLabel(ctx, p.label, color, anchor, s, view);
}

function halo(ctx: Ctx, color: string, width: number, path: () => void): void {
  for (const [style, w] of [
    [HALO, width + 3],
    [color, width],
  ] as const) {
    ctx.beginPath();
    path();
    ctx.strokeStyle = style;
    ctx.lineWidth = w;
    ctx.stroke();
  }
}

function arrowHead(ctx: Ctx, tip: Px, ux: number, uy: number, size: number, color: string): void {
  const bx = tip.x - ux * size;
  const by = tip.y - uy * size;
  const half = size * 0.6;
  ctx.beginPath();
  ctx.moveTo(tip.x, tip.y);
  ctx.lineTo(bx - uy * half, by + ux * half);
  ctx.lineTo(bx + uy * half, by - ux * half);
  ctx.closePath();
  ctx.strokeStyle = HALO;
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.fill();
}

function roundedRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number): void {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function pill(ctx: Ctx, text: string, color: string, at: Px, s: number): void {
  const pad = 6 * s;
  const h = 20 * s;
  const w = ctx.measureText(text).width + pad * 2;
  ctx.beginPath();
  roundedRect(ctx, at.x, at.y, w, h, 4 * s);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.fillStyle = '#000';
  ctx.fillText(text, at.x + pad, at.y + h / 2);
}

function setFont(ctx: Ctx, s: number): void {
  ctx.font = `600 ${Math.round(13 * s)}px system-ui, sans-serif`;
  ctx.textBaseline = 'middle';
}

function drawLabel(ctx: Ctx, text: string, color: string, anchor: Px, s: number, view: View): void {
  setFont(ctx, s);
  const w = ctx.measureText(text).width + 12 * s;
  pill(ctx, text, color, labelPos(anchor, w, 20 * s, 4 * s, view), s);
}

function drawBadge(ctx: Ctx, text: string, tone: Tone, index: number, s: number, view: View): void {
  setFont(ctx, s);
  const w = ctx.measureText(text).width + 12 * s;
  pill(ctx, text, TONE_COLOR[tone], { x: Math.max((view.width - w) / 2, 0), y: 8 * s + index * 26 * s }, s);
}
