import { describe, it, expect, beforeAll } from "bun:test";
import { call, signup } from "../test/helpers.js";

let alice: Awaited<ReturnType<typeof signup>>;
let bob: Awaited<ReturnType<typeof signup>>;

beforeAll(async () => {
  alice = await signup("alice");
  bob = await signup("bob");
});

describe("API tokens", () => {
  it("creates a token that is shown once and authenticates REST calls", async () => {
    const r = await call("POST", "/api/tokens", { name: "Claude Code" }, alice.token);
    expect(r.status).toBe(201);
    expect(r.data.token).toMatch(/^clp_[A-Za-z0-9]{40}$/);

    const me = await call("GET", "/api/auth/me", undefined, r.data.token);
    expect(me.status).toBe(200);
    expect(me.data.user.id).toBe(alice.user.id);

    const list = await call("GET", "/api/tokens", undefined, alice.token);
    const row = list.data.tokens.find((t: any) => t.id === r.data.id);
    expect(row).toMatchObject({ name: "Claude Code", kind: "pat", prefix: r.data.token.slice(0, 8) });
    expect(JSON.stringify(list.data)).not.toContain(r.data.token);
    expect(row.last_used_at).not.toBeNull();
  });

  it("validates the name", async () => {
    expect((await call("POST", "/api/tokens", {}, alice.token)).status).toBe(400);
    expect((await call("POST", "/api/tokens", { name: "x".repeat(61) }, alice.token)).status).toBe(400);
  });

  it("revoked tokens stop working", async () => {
    const r = await call("POST", "/api/tokens", { name: "temp" }, alice.token);
    expect((await call("DELETE", `/api/tokens/${r.data.id}`, undefined, alice.token)).status).toBe(200);
    expect((await call("GET", "/api/auth/me", undefined, r.data.token)).status).toBe(401);
    expect((await call("DELETE", `/api/tokens/${r.data.id}`, undefined, alice.token)).status).toBe(404);
  });

  it("an API token can't manage tokens", async () => {
    const r = await call("POST", "/api/tokens", { name: "pat" }, alice.token);
    expect((await call("GET", "/api/tokens", undefined, r.data.token)).status).toBe(403);
    expect((await call("POST", "/api/tokens", { name: "more" }, r.data.token)).status).toBe(403);
    expect((await call("DELETE", `/api/tokens/${r.data.id}`, undefined, r.data.token)).status).toBe(403);
  });

  it("users only see and revoke their own tokens", async () => {
    const r = await call("POST", "/api/tokens", { name: "alice-only" }, alice.token);
    const bobList = await call("GET", "/api/tokens", undefined, bob.token);
    expect(bobList.data.tokens.some((t: any) => t.id === r.data.id)).toBe(false);
    expect((await call("DELETE", `/api/tokens/${r.data.id}`, undefined, bob.token)).status).toBe(404);
    expect((await call("GET", "/api/auth/me", undefined, r.data.token)).status).toBe(200);
  });

  it("rejects unknown clp_ tokens and requires login", async () => {
    expect((await call("GET", "/api/auth/me", undefined, "clp_" + "x".repeat(40))).status).toBe(401);
    expect((await call("GET", "/api/tokens")).status).toBe(401);
  });
});
