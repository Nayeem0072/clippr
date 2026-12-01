import { describe, it, expect } from "bun:test";
import { copyText, nativeClipboard } from "./clipboard";

const noFallback = () => false;

describe("nativeClipboard", () => {
  it("is null in a plain browser", () => {
    expect(nativeClipboard({})).toBeNull();
  });

  it("is null when the app lacks the ClipprClipboard plugin", () => {
    expect(nativeClipboard({ Capacitor: { nativePromise: async () => {}, PluginHeaders: [{ name: "ClipprFiles" }] } })).toBeNull();
  });

  it("returns the bridge inside the Android app", () => {
    const cap = { nativePromise: async () => {}, PluginHeaders: [{ name: "ClipprClipboard" }] };
    expect(nativeClipboard({ Capacitor: cap })).toBe(cap);
  });
});

describe("copyText", () => {
  it("uses the native plugin in the app, not navigator.clipboard", async () => {
    const calls: unknown[][] = [];
    let webUsed = false;
    await copyText("hi", {
      bridge: { nativePromise: async (...a: unknown[]) => { calls.push(a); } },
      clipboard: { writeText: async () => { webUsed = true; } },
      fallback: noFallback,
    });
    expect(calls).toEqual([["ClipprClipboard", "write", { text: "hi" }]]);
    expect(webUsed).toBe(false);
  });

  it("rejects when the native plugin fails", async () => {
    const bridge = { nativePromise: async () => { throw new Error("nope"); } };
    await expect(copyText("x", { bridge, fallback: noFallback })).rejects.toThrow("nope");
  });

  it("uses navigator.clipboard in a browser", async () => {
    let got = "";
    await copyText("link", { bridge: null, clipboard: { writeText: async (t: string) => { got = t; } }, fallback: noFallback });
    expect(got).toBe("link");
  });

  it("falls back to execCommand when navigator.clipboard refuses", async () => {
    let fell = "";
    await copyText("y", {
      bridge: null,
      clipboard: { writeText: async () => { throw new Error("Write permission denied"); } },
      fallback: (t) => { fell = t; return true; },
    });
    expect(fell).toBe("y");
  });

  it("copies an empty string", async () => {
    let got: string | null = null;
    await copyText("", { bridge: null, clipboard: { writeText: async (t: string) => { got = t; } }, fallback: noFallback });
    expect(got).toBe("");
  });

  it("rejects when nothing works", async () => {
    await expect(copyText("z", { bridge: null, clipboard: undefined, fallback: noFallback })).rejects.toThrow("Couldn't copy");
  });
});
