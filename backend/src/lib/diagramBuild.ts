// Builds an Excalidraw scene from a small boxes-and-arrows spec, so Claude (via MCP) can draw a
// diagram without hand-writing Excalidraw JSON. The result is an ordinary diagram paste: people
// can open it in the editor and move things around.
//
// Layout is a simple layered graph: each node goes one layer below (or to the right of) the
// furthest node pointing at it, and nodes within a layer are ordered by their parents' positions.

import { randomInt } from "node:crypto";

export const MAX_DIAGRAM_NODES = 100;
export const MAX_DIAGRAM_EDGES = 300;
export const MAX_DIAGRAM_LABEL = 200;

export const DIAGRAM_SHAPES = ["rectangle", "ellipse", "diamond"] as const;
export type DiagramShape = (typeof DIAGRAM_SHAPES)[number];

/** Excalidraw's own light fill palette, by name. */
export const DIAGRAM_COLORS: Record<string, string> = {
  white: "#ffffff",
  gray: "#e9ecef",
  red: "#ffc9c9",
  pink: "#fcc2d7",
  purple: "#d0bfff",
  blue: "#a5d8ff",
  cyan: "#99e9f2",
  green: "#b2f2bb",
  yellow: "#ffec99",
  orange: "#ffd8a8",
};

export type DiagramNode = { id: string; label: string; shape: DiagramShape; color: string };
export type DiagramEdge = { from: string; to: string; label?: string; dashed: boolean };
export type DiagramSpec = { title?: string; direction: "down" | "right"; nodes: DiagramNode[]; edges: DiagramEdge[] };

type Fail = { ok: false; error: string };

/** Checks and normalises untrusted input (from an MCP tool call) into a DiagramSpec. */
export function parseDiagramSpec(input: { title?: unknown; direction?: unknown; nodes?: unknown; edges?: unknown }): { ok: true; spec: DiagramSpec } | Fail {
  const fail = (error: string): Fail => ({ ok: false, error });
  const label = (v: unknown, what: string): string | Fail => {
    if (typeof v !== "string" || !v.trim()) return fail(`${what} needs a label`);
    const t = v.trim();
    return t.length > MAX_DIAGRAM_LABEL ? fail(`${what}'s label is longer than ${MAX_DIAGRAM_LABEL} characters`) : t;
  };

  const direction = input.direction ?? "down";
  if (direction !== "down" && direction !== "right") return fail('direction must be "down" or "right"');

  if (!Array.isArray(input.nodes) || input.nodes.length === 0) return fail("nodes must be a non-empty array");
  if (input.nodes.length > MAX_DIAGRAM_NODES) return fail(`A diagram can have at most ${MAX_DIAGRAM_NODES} nodes`);
  const nodes: DiagramNode[] = [];
  const ids = new Set<string>();
  for (const [i, raw] of (input.nodes as unknown[]).entries()) {
    if (!raw || typeof raw !== "object") return fail(`nodes[${i}] must be an object`);
    const n = raw as Record<string, unknown>;
    const id = typeof n.id === "string" || typeof n.id === "number" ? String(n.id).trim() : "";
    if (!id) return fail(`nodes[${i}] needs an id`);
    if (ids.has(id)) return fail(`Two nodes have the id "${id}"`);
    ids.add(id);
    const l = label(n.label ?? n.id, `Node "${id}"`);
    if (typeof l !== "string") return l;
    const shape = (n.shape ?? "rectangle") as DiagramShape;
    if (!DIAGRAM_SHAPES.includes(shape)) return fail(`Node "${id}": shape must be one of ${DIAGRAM_SHAPES.join(", ")}`);
    const colorName = n.color === undefined || n.color === null ? "white" : String(n.color).toLowerCase();
    const color = DIAGRAM_COLORS[colorName];
    if (!color) return fail(`Node "${id}": color must be one of ${Object.keys(DIAGRAM_COLORS).join(", ")}`);
    nodes.push({ id, label: l, shape, color });
  }

  const rawEdges = input.edges ?? [];
  if (!Array.isArray(rawEdges)) return fail("edges must be an array");
  if (rawEdges.length > MAX_DIAGRAM_EDGES) return fail(`A diagram can have at most ${MAX_DIAGRAM_EDGES} edges`);
  const edges: DiagramEdge[] = [];
  for (const [i, raw] of (rawEdges as unknown[]).entries()) {
    if (!raw || typeof raw !== "object") return fail(`edges[${i}] must be an object`);
    const e = raw as Record<string, unknown>;
    const from = String(e.from ?? "").trim();
    const to = String(e.to ?? "").trim();
    if (!ids.has(from)) return fail(`edges[${i}]: no node with id "${from}"`);
    if (!ids.has(to)) return fail(`edges[${i}]: no node with id "${to}"`);
    if (from === to) return fail(`edges[${i}]: an edge can't point from a node to itself`);
    let edgeLabel: string | undefined;
    if (e.label !== undefined && e.label !== null && e.label !== "") {
      const l = label(e.label, `edges[${i}]`);
      if (typeof l !== "string") return l;
      edgeLabel = l;
    }
    edges.push({ from, to, label: edgeLabel, dashed: e.dashed === true });
  }

  let title: string | undefined;
  if (input.title !== undefined && input.title !== null && input.title !== "") {
    const t = label(input.title, "The diagram");
    if (typeof t !== "string") return t;
    title = t;
  }
  return { ok: true, spec: { title, direction, nodes, edges } };
}

// ─── Layout ────────────────────────────────────────────────────────────────

const FONT_SIZE = 20;
const LINE_HEIGHT = 1.25;
const CHAR_W = FONT_SIZE * 0.55; // rough average glyph width; Excalidraw re-measures on render
const WRAP_AT = 24; // characters per line inside a box
const LAYER_GAP = 110;
const SIBLING_GAP = 70;

/** Word-wrap a label to about WRAP_AT characters per line. */
export function wrapLabel(text: string, width = WRAP_AT): string {
  const out: string[] = [];
  for (const para of text.split("\n")) {
    let line = "";
    for (const word of para.split(/\s+/).filter(Boolean)) {
      if (line && line.length + 1 + word.length > width) {
        out.push(line);
        line = word;
      } else {
        line = line ? `${line} ${word}` : word;
      }
    }
    out.push(line);
  }
  return out.join("\n");
}

function textSize(text: string) {
  const lines = text.split("\n");
  return {
    width: Math.ceil(Math.max(...lines.map((l) => l.length), 1) * CHAR_W),
    height: Math.ceil(lines.length * FONT_SIZE * LINE_HEIGHT),
  };
}

type Box = { node: DiagramNode; text: string; x: number; y: number; w: number; h: number; layer: number };

/** Layer of each node: the longest path to it from a node nothing points at, ignoring back edges. */
function assignLayers(spec: DiagramSpec): Map<string, number> {
  const out = new Map<string, string[]>();
  for (const n of spec.nodes) out.set(n.id, []);
  for (const e of spec.edges) out.get(e.from)!.push(e.to);

  // Drop edges that close a cycle (found by DFS in node order) so layering terminates.
  const state = new Map<string, 1 | 2>();
  const forward = new Map<string, string[]>();
  const visit = (id: string) => {
    state.set(id, 1);
    const keep: string[] = [];
    for (const to of out.get(id)!) {
      if (state.get(to) === 1) continue; // back edge
      keep.push(to);
      if (!state.has(to)) visit(to);
    }
    forward.set(id, keep);
    state.set(id, 2);
  };
  for (const n of spec.nodes) if (!state.has(n.id)) visit(n.id);

  const layer = new Map<string, number>(spec.nodes.map((n) => [n.id, 0]));
  // Longest path on the DAG: relax in topological order (reverse DFS post-order).
  const order: string[] = [];
  const seen = new Set<string>();
  const post = (id: string) => {
    seen.add(id);
    for (const to of forward.get(id)!) if (!seen.has(to)) post(to);
    order.push(id);
  };
  for (const n of spec.nodes) if (!seen.has(n.id)) post(n.id);
  for (const id of order.reverse()) {
    for (const to of forward.get(id)!) layer.set(to, Math.max(layer.get(to)!, layer.get(id)! + 1));
  }
  return layer;
}

function layout(spec: DiagramSpec): Box[] {
  const layers = assignLayers(spec);
  const boxes = new Map<string, Box>();
  for (const node of spec.nodes) {
    const text = wrapLabel(node.label);
    const t = textSize(text);
    // Ellipses and diamonds need more room around the same text.
    const k = node.shape === "rectangle" ? 1 : node.shape === "ellipse" ? 1.35 : 1.6;
    boxes.set(node.id, {
      node,
      text,
      x: 0,
      y: 0,
      w: Math.round(Math.max(150, t.width + 40) * k),
      h: Math.round(Math.max(64, t.height + 30) * k),
      layer: layers.get(node.id)!,
    });
  }

  const byLayer: Box[][] = [];
  for (const b of boxes.values()) (byLayer[b.layer] ??= []).push(b);

  const down = spec.direction === "down";
  const across = (b: Box) => (down ? b.w : b.h); // size along the layer
  const along = (b: Box) => (down ? b.h : b.w); // size between layers

  const parents = new Map<string, string[]>();
  for (const e of spec.edges) (parents.get(e.to) ?? parents.set(e.to, []).get(e.to)!).push(e.from);
  const center = new Map<string, number>();

  let depth = 0;
  for (const row of byLayer) {
    if (!row) continue;
    // Order by the average position of already-placed parents (fewer crossings); keep input order otherwise.
    const key = (b: Box) => {
      const ps = (parents.get(b.node.id) ?? []).filter((p) => center.has(p));
      return ps.length ? ps.reduce((s, p) => s + center.get(p)!, 0) / ps.length : Number.POSITIVE_INFINITY;
    };
    const withKeys = row.map((b, i) => ({ b, i, k: key(b) }));
    withKeys.sort((a, c) => (a.k === c.k ? a.i - c.i : a.k - c.k));
    const ordered = withKeys.map((x) => x.b);

    const total = ordered.reduce((s, b) => s + across(b), 0) + SIBLING_GAP * (ordered.length - 1);
    const thick = Math.max(...ordered.map(along));
    let pos = -total / 2;
    for (const b of ordered) {
      const a = pos;
      const l = depth + (thick - along(b)) / 2;
      if (down) { b.x = Math.round(a); b.y = Math.round(l); } else { b.x = Math.round(l); b.y = Math.round(a); }
      center.set(b.node.id, a + across(b) / 2);
      pos += across(b) + SIBLING_GAP;
    }
    depth += thick + LAYER_GAP;
  }
  return [...boxes.values()];
}

/** Where the ray from the box's centre towards (dx, dy) leaves its shape. */
function exitPoint(b: Box, dx: number, dy: number): [number, number] {
  const cx = b.x + b.w / 2;
  const cy = b.y + b.h / 2;
  const hw = b.w / 2;
  const hh = b.h / 2;
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);
  let t: number;
  if (b.node.shape === "ellipse") t = 1 / Math.sqrt((dx / hw) ** 2 + (dy / hh) ** 2);
  else if (b.node.shape === "diamond") t = 1 / (ax / hw + ay / hh);
  else t = Math.min(ax ? hw / ax : Infinity, ay ? hh / ay : Infinity);
  return [cx + dx * t, cy + dy * t];
}

// ─── Excalidraw elements ───────────────────────────────────────────────────

const STROKE = "#1e1e1e";
const GAP = 6; // between an arrow's end and the shape it's bound to

function base(id: string, type: string, x: number, y: number, w: number, h: number) {
  return {
    id,
    type,
    x,
    y,
    width: w,
    height: h,
    angle: 0,
    strokeColor: STROKE,
    backgroundColor: "transparent",
    fillStyle: "solid",
    strokeWidth: 2,
    strokeStyle: "solid",
    roughness: 1,
    opacity: 100,
    groupIds: [] as string[],
    frameId: null,
    index: null,
    roundness: null as { type: number } | null,
    seed: randomInt(1, 2 ** 31),
    version: 1,
    versionNonce: randomInt(1, 2 ** 31),
    isDeleted: false,
    boundElements: [] as { id: string; type: string }[],
    updated: Date.now(),
    link: null,
    locked: false,
  };
}

function textElement(id: string, text: string, cx: number, cy: number, containerId: string | null, fontSize = FONT_SIZE) {
  const lines = text.split("\n");
  const w = Math.ceil(Math.max(...lines.map((l) => l.length), 1) * fontSize * 0.55);
  const h = Math.ceil(lines.length * fontSize * LINE_HEIGHT);
  return {
    ...base(id, "text", Math.round(cx - w / 2), Math.round(cy - h / 2), w, h),
    text,
    originalText: text,
    fontSize,
    fontFamily: 5, // Excalifont, Excalidraw's default hand-drawn font
    textAlign: "center",
    verticalAlign: "middle",
    containerId,
    autoResize: true,
    lineHeight: LINE_HEIGHT,
  };
}

/** The Excalidraw scene for a spec, as the JSON string a diagram paste stores. */
export function buildDiagramScene(spec: DiagramSpec): string {
  const boxes = layout(spec);
  const byId = new Map(boxes.map((b) => [b.node.id, b]));
  const elements: Record<string, unknown>[] = [];
  const shapes = new Map<string, ReturnType<typeof base>>();
  let seq = 0;
  const nextId = (p: string) => `${p}-${(++seq).toString(36)}-${randomInt(0, 36 ** 6).toString(36)}`;

  for (const b of boxes) {
    const shapeId = nextId("node");
    const textId = nextId("label");
    const shape = base(shapeId, b.node.shape, b.x, b.y, b.w, b.h);
    shape.backgroundColor = b.node.color;
    shape.roundness = b.node.shape === "rectangle" ? { type: 3 } : b.node.shape === "diamond" ? { type: 2 } : null;
    shape.boundElements.push({ id: textId, type: "text" });
    shapes.set(b.node.id, shape);
    elements.push(shape, textElement(textId, b.text, b.x + b.w / 2, b.y + b.h / 2, shapeId));
  }

  for (const e of spec.edges) {
    const a = byId.get(e.from)!;
    const z = byId.get(e.to)!;
    const dx = z.x + z.w / 2 - (a.x + a.w / 2);
    const dy = z.y + z.h / 2 - (a.y + a.h / 2);
    const len = Math.hypot(dx, dy) || 1;
    const [sx0, sy0] = exitPoint(a, dx, dy);
    const [ex0, ey0] = exitPoint(z, -dx, -dy);
    const sx = sx0 + (dx / len) * GAP;
    const sy = sy0 + (dy / len) * GAP;
    const ex = ex0 - (dx / len) * GAP;
    const ey = ey0 - (dy / len) * GAP;

    const arrowId = nextId("edge");
    const arrow = {
      ...base(arrowId, "arrow", Math.round(sx), Math.round(sy), Math.round(Math.abs(ex - sx)), Math.round(Math.abs(ey - sy))),
      roundness: { type: 2 },
      strokeStyle: e.dashed ? "dashed" : "solid",
      points: [[0, 0], [Math.round(ex - sx), Math.round(ey - sy)]],
      lastCommittedPoint: null,
      startBinding: { elementId: shapes.get(e.from)!.id, focus: 0, gap: GAP },
      endBinding: { elementId: shapes.get(e.to)!.id, focus: 0, gap: GAP },
      startArrowhead: null,
      endArrowhead: "arrow",
      elbowed: false,
    };
    shapes.get(e.from)!.boundElements.push({ id: arrowId, type: "arrow" });
    shapes.get(e.to)!.boundElements.push({ id: arrowId, type: "arrow" });
    elements.push(arrow);
    if (e.label) {
      const labelId = nextId("edge-label");
      arrow.boundElements.push({ id: labelId, type: "text" });
      elements.push(textElement(labelId, wrapLabel(e.label, 20), (sx + ex) / 2, (sy + ey) / 2, arrowId, 16));
    }
  }

  if (spec.title) {
    const minX = Math.min(...boxes.map((b) => b.x));
    const maxX = Math.max(...boxes.map((b) => b.x + b.w));
    const minY = Math.min(...boxes.map((b) => b.y));
    const t = textElement(nextId("title"), wrapLabel(spec.title, 50), (minX + maxX) / 2, 0, null, 28);
    t.y = Math.round(minY - 60 - t.height);
    elements.push(t);
  }

  return JSON.stringify({
    type: "excalidraw",
    version: 2,
    source: "clippr",
    elements,
    appState: {},
    files: {},
  });
}
