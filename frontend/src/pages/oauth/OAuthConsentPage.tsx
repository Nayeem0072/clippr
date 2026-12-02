import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { oauthApi } from "../../api/tokens";
import { useAuth } from "../../hooks/useAuth";
import { Button } from "../../components/ui/Button";
import { PageLoader } from "../../components/ui/Spinner";

const PARAMS = ["response_type", "client_id", "redirect_uri", "code_challenge", "code_challenge_method", "state", "scope", "resource"];

/**
 * /oauth/authorize — the consent screen of clippr's OAuth flow (backend/src/routes/oauth.ts).
 * An MCP client (e.g. a claude.ai connector) sent the user here; approving sends them back to
 * the client with a one-time code.
 */
export default function OAuthConsentPage() {
  const [search] = useSearchParams();
  const { user } = useAuth();
  const [busy, setBusy] = useState<"allow" | "deny" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const params = useMemo(() => {
    const p: Record<string, string> = {};
    for (const k of PARAMS) {
      const v = search.get(k);
      if (v !== null) p[k] = v;
    }
    return p;
  }, [search]);

  const client = useQuery({
    queryKey: ["oauth-client", params],
    queryFn: () => oauthApi.client(new URLSearchParams(params).toString()),
    retry: false,
  });

  const decide = async (approve: boolean) => {
    setBusy(approve ? "allow" : "deny");
    setError(null);
    try {
      const { redirect } = await oauthApi.decide(params, approve);
      window.location.assign(redirect);
    } catch (e: any) {
      setError(e.message ?? "Something went wrong");
      setBusy(null);
    }
  };

  if (client.isLoading) return <PageLoader />;

  return (
    <div style={{ display: "flex", justifyContent: "center", padding: "24px 0" }}>
      <div className="pp-card" style={{ padding: 28, width: "100%", maxWidth: 440, display: "flex", flexDirection: "column", gap: 16 }}>
        {client.isError ? (
          <>
            <h1 style={{ fontSize: 20, fontWeight: 700, color: "var(--color-ink)", margin: 0 }}>Can't connect</h1>
            <p style={{ fontSize: 14, color: "var(--color-ink-2)", margin: 0 }}>
              {(client.error as Error).message}. Try connecting again from the app that sent you here.
            </p>
          </>
        ) : (
          <>
            <h1 style={{ fontSize: 20, fontWeight: 700, color: "var(--color-ink)", margin: 0 }}>
              Connect {client.data!.client_name} to clippr?
            </h1>
            <p style={{ fontSize: 14, color: "var(--color-ink-2)", margin: 0, lineHeight: 1.6 }}>
              It will be able to act as <strong>@{user?.handle}</strong>:
            </p>
            <ul style={{ fontSize: 14, color: "var(--color-ink-2)", margin: 0, paddingLeft: 20, lineHeight: 1.7, listStyle: "disc" }}>
              <li>read and search every paste and collection you can see</li>
              <li>save private memory notes in your <strong>memory</strong> collection</li>
              <li>create pastes (including public ones) and edit pastes you can edit</li>
            </ul>
            <p style={{ fontSize: 12, color: "var(--color-ink-3)", margin: 0 }}>
              You'll be sent back to <strong>{client.data!.redirect_host}</strong>. You can disconnect it any time in Settings.
            </p>
            {error && <p style={{ fontSize: 13, color: "#f87171", margin: 0 }}>{error}</p>}
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap", justifyContent: "flex-end" }}>
              <Button variant="ghost" onClick={() => decide(false)} loading={busy === "deny"} disabled={busy !== null}>
                Cancel
              </Button>
              <Button onClick={() => decide(true)} loading={busy === "allow"} disabled={busy !== null}>
                Allow
              </Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
