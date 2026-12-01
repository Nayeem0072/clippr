import { describe, it, expect } from "bun:test";
import { blobToBase64, nativeFileBridge, saveBlob } from "./saveFile";

describe("nativeFileBridge", () => {
  it("is null in a plain browser", () => {
    expect(nativeFileBridge({})).toBeNull();
  });

  it("is null when Capacitor is there but the app has no ClipprFiles plugin", () => {
    const win = { Capacitor: { nativePromise: async () => ({}), PluginHeaders: [{ name: "SystemBars" }] } };
    expect(nativeFileBridge(win)).toBeNull();
  });

  it("returns the bridge inside the Android app", () => {
    const cap = { nativePromise: async () => ({}), PluginHeaders: [{ name: "ClipprFiles" }] };
    expect(nativeFileBridge({ Capacitor: cap })).toBe(cap);
  });
});

describe("blobToBase64", () => {
  it("encodes text", async () => {
    expect(await blobToBase64(new Blob(["hello"]))).toBe(btoa("hello"));
  });

  it("encodes an empty blob", async () => {
    expect(await blobToBase64(new Blob([]))).toBe("");
  });

  it("round-trips binary larger than one chunk", async () => {
    const bytes = new Uint8Array(100_000).map((_, i) => (i * 31) % 256);
    const b64 = await blobToBase64(new Blob([bytes]));
    expect(new Uint8Array(Buffer.from(b64, "base64"))).toEqual(bytes);
  });
});

describe("saveBlob", () => {
  it("hands the file to the native plugin when in the app", async () => {
    const calls: unknown[][] = [];
    const bridge = {
      PluginHeaders: [{ name: "ClipprFiles" }],
      nativePromise: async (...args: unknown[]) => { calls.push(args); return {}; },
    };
    await saveBlob(new Blob(["<svg/>"], { type: "image/svg+xml" }), "d.svg", bridge);
    expect(calls).toEqual([["ClipprFiles", "save", { data: btoa("<svg/>"), filename: "d.svg", mimeType: "image/svg+xml" }]]);
  });

  it("falls back to a generic MIME type", async () => {
    let opts: any;
    const bridge = { nativePromise: async (_p: string, _m: string, o: unknown) => { opts = o; } };
    await saveBlob(new Blob(["x"]), "x.bin", bridge);
    expect(opts.mimeType).toBe("application/octet-stream");
  });

  it("propagates a native failure so the caller can show an error", async () => {
    const bridge = { nativePromise: async () => { throw new Error("Couldn't save the file"); } };
    await expect(saveBlob(new Blob(["x"]), "x.png", bridge)).rejects.toThrow("Couldn't save the file");
  });
});
