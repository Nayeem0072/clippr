import type { FocusItem } from "../api/focus";
import { isFading } from "./focus";

/** The most tiles the board shows; the rest stay in the list. */
export const BOARD_MAX = 16;
/** On a phone the board is narrow, so it shows fewer, bigger tiles: 16 would make slivers too thin to read. */
export const BOARD_MAX_MOBILE = 8;

export type Rect = { x: number; y: number; w: number; h: number };

/** What a tile shows, from its size: the full preview, 3 lines, 1 line, or the title alone. */
export type TileTier = "large" | "medium" | "line" | "title";

/** The items the board shows: busy or pinned ones (no "Fading out"), at most `max`, in rank order. */
export function boardItems(items: FocusItem[], max = BOARD_MAX): FocusItem[] {
  return items.filter((i) => !isFading(i)).slice(0, max);
}

/**
 * Each item's share of the board: its score, but a pinned paste gets at least a quarter of the top
 * score and every tile at least `floor` of it (3%; phones pass more), so none is too small to read.
 */
export function boardWeights(items: FocusItem[], floor = 0.03): number[] {
  const top = Math.max(0, ...items.map((i) => i.score)) || 1;
  return items.map((i) => Math.max(i.score, top * floor, i.pin ? top * 0.25 : 0));
}

/** Squarified treemap: rectangles inside `box` whose areas follow `weights`, in the same order. */
export function treemap(weights: number[], box: Rect): Rect[] {
  const total = weights.reduce((s, w) => s + w, 0);
  if (!weights.length || total <= 0 || box.w <= 0 || box.h <= 0) return weights.map(() => ({ x: box.x, y: box.y, w: 0, h: 0 }));

  const order = weights.map((_, i) => i).sort((a, b) => weights[b] - weights[a]);
  const scale = (box.w * box.h) / total;
  const areas = order.map((i) => weights[i] * scale);
  const worst = (row: number[], side: number) => {
    const s = row.reduce((a, b) => a + b, 0);
    return Math.max((side * side * Math.max(...row)) / (s * s), (s * s) / (side * side * Math.min(...row)));
  };

  const out: Rect[] = new Array(weights.length);
  let free = { ...box };
  let i = 0;
  while (i < areas.length) {
    const side = Math.min(free.w, free.h);
    const row = [areas[i]];
    let j = i + 1;
    while (j < areas.length && worst([...row, areas[j]], side) <= worst(row, side)) row.push(areas[j++]);
    const sum = row.reduce((a, b) => a + b, 0);
    if (free.w >= free.h) {
      const w = sum / free.h;
      let y = free.y;
      row.forEach((a, k) => {
        const h = a / w;
        out[order[i + k]] = { x: free.x, y, w, h };
        y += h;
      });
      free = { x: free.x + w, y: free.y, w: free.w - w, h: free.h };
    } else {
      const h = sum / free.w;
      let x = free.x;
      row.forEach((a, k) => {
        const w = a / h;
        out[order[i + k]] = { x, y: free.y, w, h };
        x += w;
      });
      free = { x: free.x, y: free.y + h, w: free.w, h: free.h - h };
    }
    i = j;
  }
  return out;
}

/** How much a tile of this size (in px) can show. */
export function tileTier(r: Rect): TileTier {
  const area = r.w * r.h;
  if (area >= 90_000 && r.w >= 260 && r.h >= 220) return "large";
  if (area >= 40_000 && r.h >= 170) return "medium";
  if (area >= 20_000 && r.h >= 130) return "line";
  return "title";
}

/** How many preview lines each tier shows. */
export const PREVIEW_LINES: Record<TileTier, number> = { large: 5, medium: 3, line: 1, title: 0 };

/** Tile box metrics per tier, matching `.focus-tile` in index.css (px). */
const TILE_PAD: Record<TileTier, number> = { title: 12, line: 12, medium: 16, large: 20 };
const TILE_GAP: Record<TileTier, number> = { title: 8, line: 8, medium: 8, large: 12 };
const TITLE_SIZE: Record<TileTier, number> = { title: 13.5, line: 15, medium: 17, large: 24 };
const TITLE_MAX: Record<TileTier, number> = { title: 3, line: 2, medium: 2, large: 2 };
const HEAD_H = 14;
const META_H = 16;
const PREVIEW_LINE_H = 19; // a mono line plus the gap between lines
const PREVIEW_PAD = 14;

/**
 * How many title lines fit in a tile of height `h`, after its padding, kind row, preview and meta,
 * so the clamp ends on a whole line instead of the tile slicing a line in half. At least 1.
 */
export function titleLines(tier: TileTier, h: number, mobile = false): number {
  const gap = TILE_GAP[tier];
  let room = h - 2 * TILE_PAD[tier] - HEAD_H - gap;
  if (tier !== "title") room -= META_H + gap;
  const preview = PREVIEW_LINES[tier];
  if (tier === "large") room -= 2 * PREVIEW_LINE_H + PREVIEW_PAD + gap + 18 + gap; // preview flexes; keep 2 lines + meter
  else if (preview) room -= preview * PREVIEW_LINE_H + PREVIEW_PAD + gap;
  const lineH = (tier === "large" && mobile ? 19 : TITLE_SIZE[tier]) * 1.25;
  return Math.max(1, Math.min(TITLE_MAX[tier], Math.floor(room / lineH)));
}
