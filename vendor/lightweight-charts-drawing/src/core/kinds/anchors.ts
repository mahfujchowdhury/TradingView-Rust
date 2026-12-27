/*
 * Effective screen anchors of the derived-geometry tools: the handles sit on
 * the drawn geometry (clamped / projected), never on a free raw click point.
 * Shared by scenes, hit tests, drags and locked-anchor rendering.
 */
import type { Pt } from "../_shared";

/** Fib wedge / sector: p0 = apex, p1 = first edge end; p2's direction sets the
 *  second edge, clamped to |p0 p1|. */
export function radialAnchors(pts: Pt[]): Pt[] {
  const [p0, p1, p2raw] = pts;
  if (!p0 || !p1 || !p2raw) return pts;
  const len1 = Math.hypot(p1.x - p0.x, p1.y - p0.y);
  if (len1 < 1e-6) return pts;
  const a2 = Math.atan2(p2raw.y - p0.y, p2raw.x - p0.x);
  return [p0, p1, { x: p0.x + Math.cos(a2) * len1, y: p0.y + Math.sin(a2) * len1 }];
}

/** Time cycles: both anchors on the baseline through p1. */
export function timeCycleAnchors(pts: Pt[]): Pt[] {
  const [p1, p2] = pts;
  if (!p1 || !p2) return pts;
  return [p1, { x: p2.x, y: p1.y }];
}

/** Flat top/bottom (TV): four corner handles — the sloped edge ends and both
 *  ends of the flat line at p2's price. */
export function flatTopBottomAnchors(pts: Pt[]): Pt[] {
  const [a, b, c] = pts;
  if (!a || !b || !c) return pts;
  return [a, b, { x: a.x, y: c.y }, { x: b.x, y: c.y }];
}

/** Arc: the bulge handle sits on the arc apex (chord's perpendicular bisector). */
export function arcAnchors(pts: Pt[]): Pt[] {
  const [a, b, c] = pts;
  if (!a || !b || !c) return pts;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const u = Math.hypot(dx, dy);
  if (u < 1e-3) return pts;
  const nx = -dy / u;
  const ny = dx / u;
  const mx = (a.x + b.x) / 2;
  const my = (a.y + b.y) / 2;
  const off = (c.x - mx) * nx + (c.y - my) * ny;
  return [a, b, { x: mx + nx * off, y: my + ny * off }];
}

/** Effective anchors for a drawing kind (raw projected points otherwise). */
export function drawingAnchors(kind: string, pts: Pt[]): Pt[] {
  switch (kind) {
    case "fib-wedge":
    case "sector":
      return radialAnchors(pts);
    case "time-cycles":
      return timeCycleAnchors(pts);
    case "flat-top-bottom":
      return flatTopBottomAnchors(pts);
    case "arc":
      return arcAnchors(pts);
    default:
      return pts;
  }
}
