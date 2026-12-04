import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { tokensApi } from "../../api/tokens";
import { Button } from "../ui/Button";
import { Input } from "../ui/Input";
import { useToast } from "../ui/Toast";
import { copyText } from "../../lib/clipboard";
import { formatRelative } from "../../lib/utils";
import { usePagedList } from "../../hooks/usePagedList";
import { LoadMore } from "../ui/LoadMore";

/** Instructions users can paste into CLAUDE.md or a claude.ai project, to make memory saving reliable. */
export const MEMORY_INSTRUCTIONS = `## Memory (clippr)
Use the clippr MCP server as long-term memory.
- At the start of a substantive task, call memory_index, then memory_index with the topic for the current project (e.g. "projects/<repo>") and read the relevant notes.
- After meaningful work (a feature, fix, decision, research, plan), call save_memory with a concise Markdown note: what was done, why, key files/commands, next steps. Use the topic "projects/<repo or folder name>"; prefer update_memory when a note on the subject exists.
- For team projects, also read the group's shared memory (memory_index with group) and save what the whole team should know there (save_memory with group). Keep personal things in my private vault.
- Never save secrets. Only publish a paste (publish_paste) when I ask.`;

const sectionTitle: React.CSSProperties = {
  fontSize: 14, fontWeight: 600, color: "var(--color-ink)", margin: "0 0 20px", paddingBottom: 12, borderBottom: "1px solid var(--color-border)",
};
const subTitle: React.CSSProperties = { fontSize: 13, fontWeight: 600, color: "var(--color-ink-2)", margin: 0 };
const hint: React.CSSProperties = { fontSize: 12, color: "var(--color-ink-3)", margin: 0, lineHeight: 1.5 };

function CodeBlock({ text, label }: { text: string; label: string }) {
  const { toast } = useToast();
  return (
    <div style={{ position: "relative", minWidth: 0 }}>
      <pre
        style={{
          margin: 0, padding: "10px 12px", paddingRight: 64, borderRadius: 8, fontSize: 12, lineHeight: 1.5,
          background: "var(--color-input-bg)", border: "1px solid var(--color-border)",
          color: "var(--color-ink)", whiteSpace: "pre-wrap", wordBreak: "break-all", overflowWrap: "anywhere",
        }}
      >
        {text}
      </pre>
      <Button
        size="sm"
        variant="ghost"
        style={{ position: "absolute", top: 6, right: 6 }}
        onClick={() => copyText(text).then(() => toast(`${label} copied`, "success"), () => toast("Couldn't copy", "error"))}
      >
        Copy
      </Button>
    </div>
  );
}

/**
 * Connecting Claude over MCP: connector URL, Claude Code tokens, memory instructions, and the tokens and
 * connected apps to revoke. `bare` leaves out the card and its title (the Settings section supplies them).
 */
export function ConnectClaudeCard({ bare = false }: { bare?: boolean } = {}) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [name, setName] = useState("Claude Code");
  const [created, setCreated] = useState<string | null>(null);
  const origin = window.location.origin;
  const mcpUrl = `${origin}/api/mcp`;

  const tokens = usePagedList({ queryKey: ["api-tokens"], fetchPage: (page) => tokensApi.list(page), items: (p) => p.tokens });

  const create = useMutation({
    mutationFn: () => tokensApi.create(name.trim()),
    onSuccess: (data) => {
      setCreated(data.token);
      qc.invalidateQueries({ queryKey: ["api-tokens"] });
    },
    onError: (e: any) => toast(e.message, "error"),
  });

  const revoke = useMutation({
    mutationFn: (id: number) => tokensApi.revoke(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["api-tokens"] });
      toast("Access revoked", "success");
    },
    onError: (e: any) => toast(e.message, "error"),
  });

  const command = `claude mcp add --transport http clippr ${mcpUrl} --header "Authorization: Bearer ${created ?? "<token>"}"`;

  const body = (
      <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
        <p style={{ ...hint, fontSize: 13 }}>
          Connect Claude to clippr over MCP. Claude saves notes about your work as private Markdown pastes in a{" "}
          <strong>memory</strong> collection, keeps a <strong>Memory Index</strong> paste grouped by topic, searches your
          pastes and collections, and publishes pastes when you ask.
        </p>

        {/* claude.ai / Desktop / mobile */}
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <h3 style={subTitle}>claude.ai, Claude Desktop and mobile</h3>
          <p style={hint}>
            In Claude, open Settings → Connectors → Add custom connector, and paste this URL. You'll be asked to sign in to
            clippr and allow access.
          </p>
          <CodeBlock text={mcpUrl} label="Connector URL" />
        </div>

        {/* Claude Code */}
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <h3 style={subTitle}>Claude Code</h3>
          <p style={hint}>Create a token, then run the command in your terminal. The token is shown only once.</p>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "flex-end" }}>
            <div style={{ flex: "1 1 180px", minWidth: 0 }}>
              <Input label="Token name" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
            </div>
            <Button onClick={() => create.mutate()} loading={create.isPending} disabled={!name.trim()}>
              Create token
            </Button>
          </div>
          {created && (
            <p style={{ ...hint, color: "var(--color-ink-2)" }}>
              Token created. Copy the command now; you won't see the token again.
            </p>
          )}
          <CodeBlock text={command} label="Command" />
          <p style={hint}>
            Claude Code can also connect without a token: run <code>claude mcp add --transport http clippr {mcpUrl}</code>, then{" "}
            <code>/mcp</code> to sign in.
          </p>
        </div>

        {/* Instructions */}
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <h3 style={subTitle}>Make Claude save memory every time</h3>
          <p style={hint}>
            clippr already tells Claude when to save notes. For more reliable saving, add this to your <code>CLAUDE.md</code>{" "}
            (Claude Code) or to a project's instructions / your profile preferences (claude.ai).
          </p>
          <CodeBlock text={MEMORY_INSTRUCTIONS} label="Instructions" />
        </div>

        {/* Connected apps and tokens */}
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <h3 style={subTitle}>Tokens and connected apps</h3>
          {tokens.isLoading ? (
            <p style={hint}>Loading…</p>
          ) : !tokens.items.length ? (
            <p style={hint}>Nothing connected yet.</p>
          ) : (
            <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 8 }}>
              {tokens.items.map((t) => (
                <li
                  key={t.id}
                  style={{
                    display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", justifyContent: "space-between",
                    padding: "8px 12px", border: "1px solid var(--color-border)", borderRadius: 8,
                  }}
                >
                  <div style={{ minWidth: 0, flex: "1 1 200px" }}>
                    <div style={{ fontSize: 14, color: "var(--color-ink)", overflowWrap: "anywhere" }}>
                      {t.name}{" "}
                      <span style={{ fontSize: 11, color: "var(--color-ink-3)" }}>
                        {t.kind === "oauth" ? "connected app" : `token ${t.prefix}…`}
                      </span>
                    </div>
                    <div style={{ fontSize: 12, color: "var(--color-ink-3)" }}>
                      Created {formatRelative(t.created_at)} · {t.last_used_at ? `last used ${formatRelative(t.last_used_at)}` : "never used"}
                    </div>
                  </div>
                  <Button
                    size="sm"
                    variant="danger"
                    loading={revoke.isPending && revoke.variables === t.id}
                    onClick={() => {
                      if (confirm(`Revoke "${t.name}"? Claude will lose access through it.`)) revoke.mutate(t.id);
                    }}
                  >
                    Revoke
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <LoadMore hasNextPage={tokens.hasNextPage} isFetchingNextPage={tokens.isFetchingNextPage} fetchNextPage={tokens.fetchNextPage} />
        </div>
      </div>
  );

  if (bare) return body;
  return (
    <div className="pp-card" style={{ padding: 24 }}>
      <h2 style={sectionTitle}>Connect Claude (memory vault)</h2>
      {body}
    </div>
  );
}
