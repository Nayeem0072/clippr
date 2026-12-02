import { describe, it, expect, beforeAll } from "bun:test";
import { app } from "../app.js";
import { db } from "../db/client.js";
import { call, rpc, signup } from "../test/helpers.js";
import { isAllowedRedirectUri, pkceChallenge } from "./oauth.js";

const REDIRECT = "https://claude.ai/api/mcp/auth_callback";
const VERIFIER = "a".repeat(20) + "-verifier-" + "b".repeat(30);

let alice: Awaited<ReturnType<typeof signup>>;
let bob: Awaited<ReturnType<typeof signup>>;

beforeAll(async () => {
  alice = await signup("alice");
  bob = await signup("bob");
});

async function form(path: string, params: Record<string, string>) {
  const res = await app.fetch(
    new Request(`http://test.local${path}`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(params).toString(),
    })
  );
  const ct = res.headers.get("content-type") ?? "";
  return { status: res.status, data: ct.includes("json") ? ((await res.json()) as any) : null, res };
}

async function register(redirects = [REDIRECT]) {
  const r = await call("POST", "/api/oauth/register", { client_name: "Claude", redirect_uris: redirects });
  expect(r.status).toBe(201);
  return r.data.client_id as string;
}

async function authRequest(clientId: string, extra: Record<string, string> = {}) {
  return {
    response_type: "code",
    client_id: clientId,
    redirect_uri: REDIRECT,
    code_challenge: await pkceChallenge(VERIFIER),
    code_challenge_method: "S256",
    state: "xyz",
    ...extra,
  };
}

/** Run the whole flow up to the token response. */
async function connect(token = alice.token) {
  const clientId = await register();
  const approve = await call("POST", "/api/oauth/approve", { ...(await authRequest(clientId)), approve: true }, token);
  expect(approve.status).toBe(200);
  const url = new URL(approve.data.redirect);
  expect(url.searchParams.get("state")).toBe("xyz");
  const code = url.searchParams.get("code")!;
  const tok = await form("/api/oauth/token", { grant_type: "authorization_code", code, code_verifier: VERIFIER, client_id: clientId, redirect_uri: REDIRECT });
  expect(tok.status).toBe(200);
  return { clientId, code, tokens: tok.data };
}

describe("OAuth discovery", () => {
  it("serves protected-resource and authorization-server metadata", async () => {
    const pr = await call("GET", "/.well-known/oauth-protected-resource");
    expect(pr.data.resource).toBe("http://test.local/api/mcp");
    expect(pr.data.authorization_servers).toEqual(["http://test.local"]);
    expect((await call("GET", "/.well-known/oauth-protected-resource/api/mcp")).status).toBe(200);

    const as = await call("GET", "/.well-known/oauth-authorization-server");
    expect(as.data).toMatchObject({
      issuer: "http://test.local",
      authorization_endpoint: "http://test.local/api/oauth/authorize",
      token_endpoint: "http://test.local/api/oauth/token",
      registration_endpoint: "http://test.local/api/oauth/register",
      code_challenge_methods_supported: ["S256"],
    });
  });
});

describe("OAuth flow", () => {
  it("registers clients with safe redirect URIs only", async () => {
    expect(isAllowedRedirectUri("http://localhost:3333/callback")).toBe(true);
    expect(isAllowedRedirectUri("http://127.0.0.1/cb")).toBe(true);
    expect(isAllowedRedirectUri("http://evil.example/cb")).toBe(false);
    expect(isAllowedRedirectUri("javascript:alert(1)")).toBe(false);
    expect((await call("POST", "/api/oauth/register", { redirect_uris: ["http://evil.example/cb"] })).status).toBe(400);
    expect((await call("POST", "/api/oauth/register", {})).status).toBe(400);
  });

  it("authorize hands valid requests to the consent page", async () => {
    const clientId = await register();
    const q = new URLSearchParams(await authRequest(clientId));
    const r = await call("GET", `/api/oauth/authorize?${q}`);
    expect(r.status).toBe(302);
    const loc = new URL(r.res.headers.get("location")!);
    expect(loc.pathname).toBe("/oauth/authorize");
    expect(loc.searchParams.get("client_id")).toBe(clientId);

    // Bad redirect_uri is never redirected to.
    const bad = await call("GET", `/api/oauth/authorize?${new URLSearchParams({ ...(await authRequest(clientId)), redirect_uri: "https://evil.example/cb" })}`);
    expect(bad.status).toBe(400);
    expect(bad.res.headers.get("location")).toBeNull();

    // Missing PKCE goes back to the client as an error.
    const noPkce = await call("GET", `/api/oauth/authorize?${new URLSearchParams({ client_id: clientId, redirect_uri: REDIRECT, response_type: "code", state: "s" })}`);
    expect(noPkce.status).toBe(302);
    expect(noPkce.res.headers.get("location")).toContain("error=invalid_request");
  });

  it("consent page info needs login", async () => {
    const clientId = await register();
    const q = new URLSearchParams(await authRequest(clientId));
    expect((await call("GET", `/api/oauth/client?${q}`)).status).toBe(401);
    const r = await call("GET", `/api/oauth/client?${q}`, undefined, alice.token);
    expect(r.data).toEqual({ client_name: "Claude", redirect_host: "claude.ai" });
  });

  it("exchanges a code (PKCE) for a token that works on /api/mcp", async () => {
    const { tokens } = await connect();
    expect(tokens).toMatchObject({ token_type: "Bearer", expires_in: 3600 });
    expect(tokens.access_token).toMatch(/^clp_/);
    const r = await rpc(tokens.access_token, "tools/list");
    expect(r.status).toBe(200);

    const list = await call("GET", "/api/tokens", undefined, alice.token);
    expect(list.data.tokens.some((t: any) => t.kind === "oauth" && t.name === "Claude")).toBe(true);
  });

  it("codes are one-time and need the right verifier, client and redirect", async () => {
    const clientId = await register();
    const otherClient = await register();
    const getCode = async () => {
      const a = await call("POST", "/api/oauth/approve", { ...(await authRequest(clientId)), approve: true }, alice.token);
      return new URL(a.data.redirect).searchParams.get("code")!;
    };
    const base = { grant_type: "authorization_code", client_id: clientId, redirect_uri: REDIRECT };

    const c1 = await getCode();
    expect((await form("/api/oauth/token", { ...base, code: c1, code_verifier: "wrong".repeat(10) })).data.error).toBe("invalid_grant");
    // The failed attempt burned the code.
    expect((await form("/api/oauth/token", { ...base, code: c1, code_verifier: VERIFIER })).data.error).toBe("invalid_grant");

    const c2 = await getCode();
    expect((await form("/api/oauth/token", { ...base, client_id: otherClient, code: c2, code_verifier: VERIFIER })).data.error).toBe("invalid_grant");

    const c3 = await getCode();
    expect((await form("/api/oauth/token", { ...base, redirect_uri: "https://claude.ai/other", code: c3, code_verifier: VERIFIER })).data.error).toBe("invalid_grant");

    const c4 = await getCode();
    await db.prepare("UPDATE oauth_codes SET expires_at = 0").run();
    expect((await form("/api/oauth/token", { ...base, code: c4, code_verifier: VERIFIER })).data.error).toBe("invalid_grant");

    expect((await form("/api/oauth/token", { grant_type: "password", client_id: clientId })).data.error).toBe("unsupported_grant_type");
    expect((await form("/api/oauth/token", { grant_type: "authorization_code", client_id: "nope" })).status).toBe(401);
  });

  it("declining sends access_denied back to the client", async () => {
    const clientId = await register();
    const r = await call("POST", "/api/oauth/approve", { ...(await authRequest(clientId)), approve: false }, alice.token);
    expect(r.data.redirect).toContain("error=access_denied");
    expect(r.data.redirect).toContain("state=xyz");
  });

  it("approval needs a browser session, not an API token", async () => {
    const pat = await call("POST", "/api/tokens", { name: "p" }, alice.token);
    const clientId = await register();
    const r = await call("POST", "/api/oauth/approve", { ...(await authRequest(clientId)), approve: true }, pat.data.token);
    expect(r.status).toBe(403);
  });

  it("refresh rotates both tokens and keeps one grant row", async () => {
    const { clientId, tokens } = await connect();
    const before = (await call("GET", "/api/tokens", undefined, alice.token)).data.tokens.length;

    const r = await form("/api/oauth/token", { grant_type: "refresh_token", refresh_token: tokens.refresh_token, client_id: clientId });
    expect(r.status).toBe(200);
    expect(r.data.access_token).not.toBe(tokens.access_token);
    expect(r.data.refresh_token).not.toBe(tokens.refresh_token);
    expect((await rpc(r.data.access_token, "ping")).status).toBe(200);
    expect((await rpc(tokens.access_token, "ping")).status).toBe(401);
    // The old refresh token is spent.
    expect((await form("/api/oauth/token", { grant_type: "refresh_token", refresh_token: tokens.refresh_token, client_id: clientId })).data.error).toBe("invalid_grant");
    expect((await call("GET", "/api/tokens", undefined, alice.token)).data.tokens.length).toBe(before);
  });

  it("expired access tokens are rejected", async () => {
    const { tokens } = await connect();
    await db.prepare("UPDATE api_tokens SET expires_at = 1 WHERE kind = 'oauth'").run();
    expect((await rpc(tokens.access_token, "ping")).status).toBe(401);
  });

  it("revoking the grant in Settings kills access and refresh", async () => {
    const { clientId, tokens } = await connect(bob.token);
    const grant = (await call("GET", "/api/tokens", undefined, bob.token)).data.tokens.find((t: any) => t.kind === "oauth");
    expect((await call("DELETE", `/api/tokens/${grant.id}`, undefined, bob.token)).status).toBe(200);
    expect((await rpc(tokens.access_token, "ping")).status).toBe(401);
    expect((await form("/api/oauth/token", { grant_type: "refresh_token", refresh_token: tokens.refresh_token, client_id: clientId })).data.error).toBe("invalid_grant");
  });

  it("revocation endpoint (RFC 7009)", async () => {
    const { clientId, tokens } = await connect();
    expect((await form("/api/oauth/revoke", { token: tokens.refresh_token, client_id: clientId })).status).toBe(200);
    expect((await rpc(tokens.access_token, "ping")).status).toBe(401);
    expect((await form("/api/oauth/revoke", { token: "garbage" })).status).toBe(200);
  });
});
