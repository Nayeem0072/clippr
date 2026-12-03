import { describe, it, expect } from "bun:test";
import { buildDiagramScene, parseDiagramSpec, wrapLabel, MAX_DIAGRAM_NODES, type DiagramSpec } from "./diagramBuild.js";
import { validateDiagram } from "./diagram.js";

const spec = (input: Parameters<typeof parseDiagramSpec>[0]): DiagramSpec => {
  const r = parseDiagramSpec(input);
  if (!r.ok) throw new Error(r.error);
  return r.spec;
};

const scene = (s: DiagramSpec) => JSON.parse(buildDiagramScene(s));
const shapeOf = (els: any[], label: string) => {
  const t = els.find((e) => e.type === "text" && e.text === label);
  return els.find((e) => e.id === t.containerId);
};

describe("parseDiagramSpec", () => {
  it("fills defaults", () => {
    const s = spec({ nodes: [{ id: "api" }, { id: "db", label: "Postgres", shape: "ellipse", color: "Blue" }], edges: [{ from: "api", to: "db" }] });
    expect(s.direction).toBe("down");
    expect(s.nodes[0]).toEqual({ id: "api", label: "api", shape: "rectangle", color: "#ffffff" });
    expect(s.nodes[1].color).toBe("#a5d8ff");
    expect(s.edges[0]).toEqual({ from: "api", to: "db", label: undefined, dashed: false });
  });

  it("rejects bad input with a useful message", () => {
    const err = (input: any) => {
      const r = parseDiagramSpec(input);
      return r.ok ? "" : r.error;
    };
    expect(err({ nodes: [] })).toContain("non-empty");
    expect(err({ nodes: [{ id: "a" }, { id: "a" }] })).toContain('Two nodes have the id "a"');
    expect(err({ nodes: [{ id: "a", shape: "star" }] })).toContain("shape must be");
    expect(err({ nodes: [{ id: "a", color: "teal" }] })).toContain("color must be");
    expect(err({ nodes: [{ id: "a" }], edges: [{ from: "a", to: "b" }] })).toContain('no node with id "b"');
    expect(err({ nodes: [{ id: "a" }], edges: [{ from: "a", to: "a" }] })).toContain("itself");
    expect(err({ nodes: [{ id: "a", label: "x".repeat(201) }] })).toContain("longer than");
    expect(err({ nodes: [{ id: "a" }], direction: "up" })).toContain("direction");
    expect(err({ nodes: Array.from({ length: MAX_DIAGRAM_NODES + 1 }, (_, i) => ({ id: `n${i}` })) })).toContain("at most");
  });
});

describe("wrapLabel", () => {
  it("wraps long labels at word boundaries and keeps explicit breaks", () => {
    expect(wrapLabel("one two three four five six seven", 10)).toBe("one two\nthree four\nfive six\nseven");
    expect(wrapLabel("a\nb")).toBe("a\nb");
  });
});

describe("buildDiagramScene", () => {
  const s = spec({
    title: "Checkout",
    nodes: [{ id: "web", label: "Web app" }, { id: "api", label: "API" }, { id: "db", label: "DB", shape: "ellipse" }, { id: "q", label: "Queue" }],
    edges: [{ from: "web", to: "api", label: "HTTPS" }, { from: "api", to: "db" }, { from: "api", to: "q", dashed: true }],
  });

  it("produces a scene the diagram validator accepts, with all labels searchable", () => {
    const json = buildDiagramScene(s);
    const v = validateDiagram(json);
    expect(v.ok).toBe(true);
    if (v.ok) for (const w of ["Web app", "API", "DB", "Queue", "HTTPS", "Checkout"]) expect(v.text).toContain(w);
  });

  it("binds labels and arrows both ways", () => {
    const els = scene(s).elements as any[];
    const ids = new Set(els.map((e) => e.id));
    expect(ids.size).toBe(els.length);
    for (const e of els) {
      for (const b of e.boundElements ?? []) expect(ids.has(b.id)).toBe(true);
      if (e.containerId) expect(els.find((c) => c.id === e.containerId).boundElements.some((b: any) => b.id === e.id)).toBe(true);
    }
    const arrows = els.filter((e) => e.type === "arrow");
    expect(arrows).toHaveLength(3);
    for (const a of arrows) {
      const start = els.find((e) => e.id === a.startBinding.elementId);
      const end = els.find((e) => e.id === a.endBinding.elementId);
      expect(start.boundElements.some((b: any) => b.id === a.id)).toBe(true);
      expect(end.boundElements.some((b: any) => b.id === a.id)).toBe(true);
    }
    expect(arrows.filter((a) => a.strokeStyle === "dashed")).toHaveLength(1);
  });

  it("lays out layers top-down without overlaps", () => {
    const els = scene(s).elements as any[];
    const web = shapeOf(els, "Web app");
    const api = shapeOf(els, "API");
    const db = shapeOf(els, "DB");
    const q = shapeOf(els, "Queue");
    expect(api.y).toBeGreaterThan(web.y + web.height);
    expect(db.y).toBeGreaterThan(api.y + api.height);
    expect(Math.abs(db.y + db.height / 2 - (q.y + q.height / 2))).toBeLessThan(1); // same layer
    const shapes = [web, api, db, q];
    for (const a of shapes) for (const b of shapes) {
      if (a === b) continue;
      const apart = a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;
      expect(apart).toBe(true);
    }
  });

  it("arrows start and end near their shapes", () => {
    const els = scene(s).elements as any[];
    const api = shapeOf(els, "API");
    const db = shapeOf(els, "DB");
    const arrow = els.find((e) => e.type === "arrow" && e.startBinding.elementId === api.id && e.endBinding.elementId === db.id);
    const [dx, dy] = arrow.points[1];
    expect(arrow.y).toBeGreaterThanOrEqual(api.y + api.height); // leaves the bottom of API
    expect(arrow.y + dy).toBeLessThanOrEqual(db.y); // stops above DB
    expect(Math.abs(arrow.x + dx / 2 - (api.x + api.width / 2))).toBeLessThan(api.width);
  });

  it("lays out left-to-right and survives cycles", () => {
    const r = spec({ direction: "right", nodes: [{ id: "a" }, { id: "b" }, { id: "c" }], edges: [{ from: "a", to: "b" }, { from: "b", to: "c" }, { from: "c", to: "a" }] });
    const els = scene(r).elements as any[];
    const [a, b, c] = ["a", "b", "c"].map((l) => shapeOf(els, l));
    expect(b.x).toBeGreaterThan(a.x + a.width);
    expect(c.x).toBeGreaterThan(b.x + b.width);
    expect(els.filter((e) => e.type === "arrow")).toHaveLength(3);
  });

  it("omits the title when none is given", () => {
    const els = scene(spec({ nodes: [{ id: "solo" }] })).elements as any[];
    expect(els.filter((e) => e.type === "text")).toHaveLength(1);
  });
});
