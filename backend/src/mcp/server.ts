import { Hono, type Context } from "hono";
import { authenticate } from "../middleware/auth.js";
import { apiOrigin } from "../lib/siteUrl.js";
import { pendingRequestsNote } from "../lib/comments.js";
import { TOOLS, ToolError, type ToolResult } from "./tools.js";
import type { AuthUser } from "../types/index.js";

/**
 * clippr's MCP server (Model Context Protocol, Streamable HTTP transport, stateless).
 *
 * Every POST carries one JSON-RPC message (or a batch) and gets a plain JSON response: no
 * sessions and no SSE stream, which suits serverless hosts (each request may hit a new
 * instance). Callers authenticate with `Authorization: Bearer clp_…`: a personal access token
 * from Settings, or an OAuth access token (routes/oauth.ts) for claude.ai connectors.
 */

export const SERVER_NAME = "clippr";
export const SERVER_VERSION = "1.0.0";
const SUPPORTED_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];

export const INSTRUCTIONS = `clippr is the user's pastebin and long-term memory vault.

Memory:
- At the start of a substantive task, call memory_index. A small vault comes back in full; a large one comes back as a list of topics. Then call memory_index with the topic for the work at hand (e.g. the project: "projects/<repo>" or just "<repo>"; matching ignores case, "-", "_" and spaces) and read_paste the notes that look relevant.
- Save as each piece of work lands, not at the end of a session, and without being asked: in the same turn you commit, open a pull request, or hear from the user that something is merged, shipped or done; when research, a plan or a fix is finished; and when the user teaches you something. A long session that ships several things should leave several saves or updates. If you notice you've done meaningful work and saved nothing, save now. Call save_memory with a concise Markdown note a future session could pick up from: what was done, why, key files/commands/links, and open questions or next steps. Pick a topic (use / to nest): for project work use "projects/<repo or folder name>", and reuse topics already in the vault. A topic that matches an existing one apart from case or punctuation is filed under the existing spelling.
- If a note on the same subject already exists, prefer update_memory (e.g. append a dated "## Update" section) over a new note.
- Don't save trivial exchanges, and never save secrets (passwords, API keys, tokens, private keys).
- Memory notes are private unless saved to a group. Groups have shared memory: memory_index lists the group vaults the user can read. When working on something that belongs to one of the user's groups (a team project), also read memory_index with that group, and save knowledge the whole team should have (conventions, architecture, how-tos, outcomes) with save_memory's group. Keep personal preferences and anything private in the personal vault. update_memory works on group notes too.

Decisions:
- When the user settles something worth keeping (a design choice, trade-off or policy, with its reasons; e.g. picking one of several options you offered), call record_decision in that same turn with the project, the decision, why, and the options considered. Use group for a team's shared log when the work belongs to one of their groups.
- Before re-deciding something, or when asked "why did we…?", check list_decisions for that project.

Other pastes:
- search, read_paste, list_collections and list_collection reach every paste and collection the user can see.
- The inbox hands things between the user's devices and sessions. When the user asks to save something "for later", "for my laptop" or "for Claude Code", use send_to_inbox. When they say they sent you something, or ask what's waiting, use read_inbox, then inbox_done for the items you handled.
- list_groups and list_group_pastes show the user's groups and what members have shared in them (e.g. "what's new in my team").
- Comments: people can ask Claude for things in a paste's comments ("@claude add an item for …"). When the user asks you to check or handle comments/requests, call list_comments with for_claude: true, do each request (e.g. add_checklist_items, update_paste), then reply with add_comment (reply_to the comment) saying what you did; Claude's reply marks the request as answered. Read a paste's discussion with list_comments({ slug }).
- share_paste gives a paste to other clippr users (only when the user asks); list_received shows what others sent or shared with the user.
- publish_paste creates a PUBLIC paste by default: only publish when the user asks, and give them the link.
- update_paste edits a paste the user may edit; pass expected_updated_at from read_paste.
- paste_history and diff_paste show how a paste changed over time (e.g. "what changed since Monday?" → diff_paste with since); restore_paste_version undoes changes, only when the user asks.
- The Daily Planner is the user's own to-do list for the day (not a paste): planner_today reads it, planner_add adds tasks, planner_check ticks them, planner_past shows earlier days. Each call needs date, the user's local date today (YYYY-MM-DD). When the user says "add to my planner" or "what's on today", use these, not checklists.
- Checklists (language "checklist") are the user's to-do lists. When you finish a task that is on one the user pointed you to, tick it with check_items; add follow-up tasks with add_checklist_items. Don't rewrite a checklist with update_paste just to tick items.
- Sheets (language "sheet") are small spreadsheets. Make one with write_sheet when the user wants a table they can keep editing (budgets, comparisons, trackers); change cells with set_cells and add rows with append_rows rather than rewriting it. read_paste shows a sheet as a table with column letters and row numbers.`;

/** The fixed instructions, plus anything waiting for this user right now (open @claude requests). */
async function instructionsFor(user: AuthUser): Promise<string> {
  try {
    const note = await pendingRequestsNote(user);
    return note ? `${INSTRUCTIONS}\n\nRight now:\n${note}` : INSTRUCTIONS;
  } catch (err) {
    console.error("[mcp] pending requests note failed", err);
    return INSTRUCTIONS;
  }
}

type JsonRpcId = string | number | null;
type JsonRpcRequest = { jsonrpc?: string; id?: JsonRpcId; method?: unknown; params?: any };
type JsonRpcResponse =
  | { jsonrpc: "2.0"; id: JsonRpcId; result: unknown }
  | { jsonrpc: "2.0"; id: JsonRpcId; error: { code: number; message: string; data?: unknown } };

const rpcError = (id: JsonRpcId, code: number, message: string): JsonRpcResponse => ({ jsonrpc: "2.0", id, error: { code, message } });

export function listTools() {
  return TOOLS.map(({ run: _run, ...t }) => t);
}

export async function callTool(user: AuthUser, name: unknown, args: unknown): Promise<ToolResult | null> {
  const tool = TOOLS.find((t) => t.name === name);
  if (!tool) return null;
  try {
    return await tool.run(user, args && typeof args === "object" && !Array.isArray(args) ? (args as Record<string, unknown>) : {});
  } catch (err) {
    if (err instanceof ToolError) return { content: [{ type: "text", text: err.message }], isError: true };
    console.error(`[mcp] tool ${tool.name} failed`, err);
    return { content: [{ type: "text", text: "Something went wrong on the clippr server. Try again." }], isError: true };
  }
}

/** Handle one JSON-RPC message. Returns null for notifications (no reply). */
async function handleMessage(user: AuthUser, msg: JsonRpcRequest): Promise<JsonRpcResponse | null> {
  const isRequest = msg && typeof msg === "object" && "id" in msg && msg.id !== undefined;
  const id: JsonRpcId = isRequest ? (msg.id as JsonRpcId) : null;
  if (!msg || typeof msg !== "object" || typeof msg.method !== "string") {
    // A response from the client (we never send requests) or garbage.
    return isRequest ? rpcError(id, -32600, "Invalid request") : null;
  }
  if (!isRequest) return null; // notifications/initialized, notifications/cancelled, …

  switch (msg.method) {
    case "initialize": {
      const requested = msg.params?.protocolVersion;
      const protocolVersion = SUPPORTED_VERSIONS.includes(requested) ? requested : SUPPORTED_VERSIONS[0];
      return {
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion,
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: SERVER_NAME, title: "clippr", version: SERVER_VERSION },
          instructions: await instructionsFor(user),
        },
      };
    }
    case "ping":
      return { jsonrpc: "2.0", id, result: {} };
    case "tools/list":
      return { jsonrpc: "2.0", id, result: { tools: listTools() } };
    case "tools/call": {
      const result = await callTool(user, msg.params?.name, msg.params?.arguments);
      if (!result) return rpcError(id, -32602, `Unknown tool: ${String(msg.params?.name)}`);
      return { jsonrpc: "2.0", id, result };
    }
    // We offer no prompts/resources, but answer politely in case a client asks anyway.
    case "prompts/list":
      return { jsonrpc: "2.0", id, result: { prompts: [] } };
    case "resources/list":
      return { jsonrpc: "2.0", id, result: { resources: [] } };
    case "resources/templates/list":
      return { jsonrpc: "2.0", id, result: { resourceTemplates: [] } };
    default:
      return rpcError(id, -32601, `Method not found: ${msg.method}`);
  }
}

function unauthorized(c: Context) {
  c.header(
    "WWW-Authenticate",
    `Bearer resource_metadata="${apiOrigin(c)}/.well-known/oauth-protected-resource"`
  );
  return c.json({ jsonrpc: "2.0", id: null, error: { code: -32001, message: "Unauthorized: connect clippr with an API token or OAuth" } }, 401);
}

export const mcpRoutes = new Hono();

mcpRoutes.post("/", async (c) => {
  const auth = await authenticate(c);
  // Only API tokens: a browser cookie must not let another site drive the MCP endpoint.
  if (!auth || auth.via !== "token") return unauthorized(c);

  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json(rpcError(null, -32700, "Parse error"), 400);
  }

  if (Array.isArray(body)) {
    if (body.length === 0) return c.json(rpcError(null, -32600, "Invalid request"), 400);
    const replies = (await Promise.all(body.map((m) => handleMessage(auth.user, m)))).filter(Boolean);
    return replies.length ? c.json(replies) : c.body(null, 202);
  }
  const reply = await handleMessage(auth.user, body as JsonRpcRequest);
  return reply ? c.json(reply) : c.body(null, 202);
});

// No server-initiated stream and no sessions to end (stateless server).
mcpRoutes.on(["GET", "DELETE"], "/", (c) => {
  c.header("Allow", "POST");
  return c.json(rpcError(null, -32000, "Method not allowed: this server is stateless, use POST"), 405);
});
