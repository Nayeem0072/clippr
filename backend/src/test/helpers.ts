// Shared helpers for tests that drive the real Hono app via app.fetch.
import { expect } from "bun:test";
import { app } from "../app.js";

export type Json = Record<string, any>;

export async function call(method: string, path: string, body?: unknown, token?: string, headers: Record<string, string> = {}) {
  const res = await app.fetch(
    new Request(`http://test.local${path}`, {
      method,
      headers: {
        "content-type": "application/json",
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...headers,
      },
      body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
    })
  );
  const ct = res.headers.get("content-type") ?? "";
  const data = ct.includes("json") ? ((await res.json()) as Json) : null;
  return { status: res.status, data: data as Json, res };
}

export const uid = () => Math.random().toString(36).slice(2, 8);

export async function signup(name: string) {
  const h = `${name}-${uid()}`;
  const r = await call("POST", "/api/auth/signup", { email: `${h}@example.com`, password: "password123", handle: h });
  expect(r.status).toBe(201);
  return { token: r.data.token as string, user: r.data.user as Json };
}

/** A user plus a personal access token for them. */
export async function signupWithToken(name: string) {
  const u = await signup(name);
  const t = await call("POST", "/api/tokens", { name: "test" }, u.token);
  expect(t.status).toBe(201);
  return { ...u, pat: t.data.token as string, patId: t.data.id as number };
}

let rpcId = 0;
/** One MCP JSON-RPC request. */
export async function rpc(token: string | undefined, method: string, params?: unknown) {
  return call("POST", "/api/mcp", { jsonrpc: "2.0", id: ++rpcId, method, params }, token);
}

/** Call an MCP tool; returns its text and isError flag. */
export async function tool(token: string, name: string, args: Json = {}) {
  const r = await rpc(token, "tools/call", { name, arguments: args });
  expect(r.status).toBe(200);
  if (r.data.error) throw new Error(`rpc error: ${r.data.error.message}`);
  return { text: r.data.result.content.map((c: Json) => c.text).join("\n") as string, isError: !!r.data.result.isError };
}

/** The slug in the first paste URL of a tool's reply. */
export function slugFrom(text: string): string {
  const m = text.match(/\/docs\/([A-Za-z0-9_-]+)/);
  if (!m) throw new Error(`no paste link in: ${text}`);
  return m[1];
}
