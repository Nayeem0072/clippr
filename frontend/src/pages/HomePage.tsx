import { Fragment, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { trendingApi } from "../api/trending";
import { DocCard } from "../components/document/DocCard";
import { CHANGELOG } from "../lib/changelog";
import { displayValue, evaluateSheet } from "../lib/sheetFormula";

function TrendingPublicDocs() {
  const { data } = useQuery({
    queryKey: ["trending"],
    queryFn: () => trendingApi.list(6, 7).catch(() => ({ results: [], window_days: 7 })),
    staleTime: 5 * 60_000,
  });

  if (!data?.results.length) return null;

  return (
    <section className="home-trending">
      <div className="home-section-head">
        <h2 className="home-eyebrow">Trending this week</h2>
        <Link to="/search" className="home-link">See all →</Link>
      </div>
      <div className="home-trending-grid">
        {data.results.map((r) => (
          <DocCard key={r.slug} slug={r.slug} title={r.title} language={r.language}
            privacy={r.privacy} created_at={r.created_at} owner_handle={r.owner_handle}
            weekly_views={r.weekly_views} />
        ))}
      </div>
    </section>
  );
}

const SparkleIcon = () => (
  <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
    <path d="M8 1.5l1.6 4.1 4.1 1.6-4.1 1.6L8 12.9 6.4 8.8 2.3 7.2l4.1-1.6L8 1.5z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round"/>
    <path d="M13 11.5v3M11.5 13h3" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round"/>
  </svg>
);

/** Pill above the headline: the latest changelog entry, linking to /whats-new. */
function WhatsNewPill() {
  const latest = CHANGELOG[0];
  return (
    <Link to="/whats-new" className="home-whatsnew" aria-label={`What's new${latest ? `: ${latest.title}` : ""}`}>
      <span className="home-whatsnew-icon"><SparkleIcon /></span>
      <span className="home-whatsnew-label">What's new</span>
      {latest && <span className="home-whatsnew-title">{latest.title}</span>}
      <span aria-hidden="true" className="home-whatsnew-arrow">→</span>
    </Link>
  );
}

const Check = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="home-check-icon">
    <path d="M20 6L9 17l-5-5" />
  </svg>
);

function Tile({ title, text, wide, isNew, action, children }: {
  title: string; text: string; wide?: boolean; isNew?: boolean; action?: React.ReactNode; children: React.ReactNode;
}) {
  return (
    <div className={`home-tile${wide ? " home-tile--wide" : ""}`}>
      <div className="home-tile-head">
        <div>
          <h3>{title}{isNew && <span className="home-new">New</span>}</h3>
          <p>{text}</p>
        </div>
        {action}
      </div>
      {children}
    </div>
  );
}

const PRIVACY = [
  { label: "Public", note: "Anyone with the link" },
  { label: "Group", note: "Members only", active: true },
  { label: "Private", note: "People you pick" },
];

const TODOS = [
  { text: "Rotate the staging API keys", done: true },
  { text: "Update the deploy runbook", done: false },
  { text: "Review Ana's migration", done: false },
];

/** A small working checklist: the boxes really tick, like they do on a checklist paste. */
function TodoDemo() {
  const [done, setDone] = useState(() => TODOS.map((t) => t.done));
  const count = done.filter(Boolean).length;
  return (
    <div className="home-well home-todo">
      <span className="home-todo-progress">
        <span>{count} of {TODOS.length} done</span>
        <span className="home-todo-bar" aria-hidden="true">
          <span style={{ width: `${(count / TODOS.length) * 100}%` }} />
        </span>
      </span>
      {TODOS.map((t, i) => (
        <label key={t.text} className={`home-todo-item${done[i] ? " done" : ""}`}>
          <input
            type="checkbox"
            checked={done[i]}
            onChange={(e) => setDone((d) => d.map((v, j) => (j === i ? e.target.checked : v)))}
          />
          <span>{t.text}</span>
        </label>
      ))}
    </div>
  );
}

const SHEET_ITEMS = [
  { item: "Hosting", cost: "24" },
  { item: "Database", cost: "29" },
  { item: "Domain", cost: "1.5" },
];
const SHEET_TOTAL = "=SUM(B2:B4)";

/** A small working sheet: change a cost and the total recalculates with the same formula engine sheet pastes use. */
function SheetDemo() {
  const [costs, setCosts] = useState(() => SHEET_ITEMS.map((r) => r.cost));
  const rows = [["Item", "Cost"], ...SHEET_ITEMS.map((r, i) => [r.item, costs[i]]), ["Total", SHEET_TOTAL]];
  const total = displayValue(evaluateSheet(rows)[rows.length - 1][1]);
  return (
    <div className="home-well home-sheet">
      <div className="home-sheet-grid" role="group" aria-label="Example sheet: a monthly budget">
        <span className="home-sheet-corner" aria-hidden="true" />
        <span className="home-sheet-col" aria-hidden="true">A</span>
        <span className="home-sheet-col" aria-hidden="true">B</span>
        <span className="home-sheet-row" aria-hidden="true">1</span>
        <span className="home-sheet-cell home-sheet-head">Item</span>
        <span className="home-sheet-cell home-sheet-head home-sheet-num">Cost</span>
        {SHEET_ITEMS.map((r, i) => (
          <Fragment key={r.item}>
            <span className="home-sheet-row" aria-hidden="true">{i + 2}</span>
            <span className="home-sheet-cell">{r.item}</span>
            <input
              className="home-sheet-cell home-sheet-input"
              inputMode="decimal"
              aria-label={`Cost of ${r.item}`}
              value={costs[i]}
              onChange={(e) => setCosts((c) => c.map((v, j) => (j === i ? e.target.value : v)))}
            />
          </Fragment>
        ))}
        <span className="home-sheet-row" aria-hidden="true">5</span>
        <span className="home-sheet-cell home-sheet-total">Total</span>
        <span className="home-sheet-cell home-sheet-total home-sheet-num" aria-live="polite">{total}</span>
      </div>
      <span className="home-sheet-formula" aria-hidden="true">
        <span className="home-sheet-fx">fx</span>B5 <code>{SHEET_TOTAL}</code>
      </span>
    </div>
  );
}

const ToolIcon = () => (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" />
  </svg>
);

const MEMORY_TOPICS = [
  { topic: "projects/mail", notes: 4 },
  { topic: "projects/clippr", notes: 7 },
  { topic: "how-tos", notes: 2 },
];

const MEMBERS = [
  { initial: "M", color: "var(--home-c1)" },
  { initial: "A", color: "var(--home-c2)" },
  { initial: "K", color: "var(--home-c3)" },
];

export default function HomePage() {
  return (
    <div className="home">
      <div className="home-split">
        <section className="home-intro">
          <WhatsNewPill />
          <h1>One place for the <span className="home-accent">bits</span> your team keeps sharing</h1>
          <p className="home-lede">
            Stop digging through chat history for that one config. Put it in Clippr, share the link, and find it again later.
          </p>
          <ul className="home-checks">
            <li><Check />Search every paste by title, code, diagram label, to-do or sheet cell</li>
            <li><Check />Send a paste straight to a teammate</li>
            <li><Check />Save the ones you keep coming back to</li>
            <li><Check />Connect it to Claude.ai or Claude Code</li>
          </ul>
          <div className="home-ctas">
            <Link to="/signup" className="btn-primary btn-lg">Get started free</Link>
            <Link to="/search" className="btn-ghost btn-lg">Search pastes</Link>
          </div>
        </section>

        <section className="home-tiles" aria-label="Features">
          <Tile title="Code that reads well" text="Highlighted when you save, in 30 languages." wide>
            <pre className="home-code" aria-label="Example TypeScript paste">
              <span className="k">export function</span> <span className="f">useDebounce</span>{"<T>(value: T, ms = "}<span className="n">300</span>{") {\n"}
              {"  "}<span className="k">const</span>{" [v, setV] = useState(value);\n"}
              {"  useEffect(() => {\n"}
              {"    "}<span className="k">const</span>{" t = setTimeout(() => setV(value), ms);\n"}
              {"    "}<span className="k">return</span>{" () => clearTimeout(t);\n"}
              {"  }, [value, ms]);\n"}
              {"  "}<span className="k">return</span>{" v;\n}"}
            </pre>
          </Tile>

          <Tile title="Diagrams" text="Sketch boxes and arrows right in a paste.">
            <div className="home-well home-diagram" aria-hidden="true">
              <span className="home-node">Browser</span>
              <span className="home-edge" />
              <span className="home-node home-node--accent">API</span>
              <span className="home-edge" />
              <span className="home-node home-node--db">DB</span>
            </div>
          </Tile>

          <Tile title="To-do lists" text="Tick items off right on the paste. On group lists, your teammates can too.">
            <TodoDemo />
          </Tile>

          <Tile title="Sheets" isNew wide
            text="Small spreadsheets in a paste, with formulas. Import a CSV, and edit cells right on the page.">
            <SheetDemo />
          </Tile>

          <Tile title="Mux: pastes side by side" text="Split your screen into panes and edit several pastes at once." wide>
            <div className="home-well home-mux" aria-hidden="true">
              <div className="home-pane home-pane--tall">
                <b>schema.sql</b>
                {"CREATE TABLE documents (\n  id TEXT PRIMARY KEY,\n  title TEXT,\n  privacy TEXT …"}
              </div>
              <div className="home-pane"><b>routes.ts</b>{'app.get("/api/…'}</div>
              <div className="home-pane"><b>notes.md</b>## TODO</div>
            </div>
          </Tile>

          <Tile title="You decide who sees it" text="Set it per paste.">
            <div className="home-privacy">
              {PRIVACY.map((p) => (
                <span key={p.label} className={`home-privacy-row${p.active ? " active" : ""}`}>
                  <span>{p.label}</span>
                  <span className="home-muted">{p.note}</span>
                </span>
              ))}
            </div>
          </Tile>

          <Tile title="Groups and organizations" text="Invite with a link. Members, admins and owners.">
            <div className="home-members">
              <span className="home-avatars" aria-hidden="true">
                {MEMBERS.map((m) => (
                  <span key={m.initial} style={{ background: m.color }}>{m.initial}</span>
                ))}
              </span>
              <span className="home-muted">Platform team · 3 members</span>
            </div>
          </Tile>

          <Tile title="Links that preview" text="Paste a link in chat and the code shows up." wide>
            <div className="home-well home-preview" aria-hidden="true">
              <span className="home-preview-bar" />
              <span className="home-preview-text">
                <b>deploy.yml · Clippr</b>
                <span>name: deploy on: push jobs: build …</span>
              </span>
            </div>
          </Tile>

          <Tile title="Works with Claude" isNew wide
            text="Connect Clippr to Claude.ai or Claude Code, then ask Claude to find, save or update your pastes."
            action={<Link to="/settings?section=claude" className="home-link home-tile-action">How to connect →</Link>}>
            <div className="home-well home-claude-chat" aria-hidden="true">
              <span className="home-claude-ask">Remember how we deploy the mail relay</span>
              <span className="home-claude-reply">
                <b>Claude</b>
                <span className="home-claude-tool"><ToolIcon />save_memory</span>
                <span className="home-muted">Saved to <span className="home-claude-topic">projects/mail</span></span>
              </span>
            </div>
          </Tile>

          <Tile title="A memory for Claude" isNew
            text="Claude saves what it learns as private notes and reads them back next session.">
            <div className="home-well home-memory" aria-hidden="true">
              <span className="home-memory-head">Memory Index</span>
              {MEMORY_TOPICS.map((m) => (
                <span key={m.topic} className="home-memory-row">
                  <span>{m.topic}</span>
                  <span className="home-muted">{m.notes} notes</span>
                </span>
              ))}
            </div>
          </Tile>

          <Tile title="Ask @claude" isNew text="Leave a request in a paste's comments. Claude does it and replies.">
            <div className="home-well home-comment" aria-hidden="true">
              <span><b>@ana</b> <span className="home-claude-topic">@claude</span> add an item for DKIM key rotation</span>
              <span className="home-comment-reply">
                <span className="home-comment-via">via Claude</span>
                <span>Added it to the list.</span>
              </span>
            </div>
          </Tile>
        </section>
      </div>

      <TrendingPublicDocs />

      <p className="home-disclaimer" role="note">
        <strong>Heads up:</strong> pastes aren't encrypted. Clippr stores what you paste as it is, so please don't
        put passwords, API keys or other secrets in it, even in private pastes.
      </p>
    </div>
  );
}
