import type { DocEditor } from "../../api/documents";

/** "@bob is editing" / "@bob and @carol are editing" / "@bob +2 are editing". Nothing when empty. */
export function editorsLabel(editors: DocEditor[], also = false): string {
  const verb = also ? "also editing" : "editing";
  const [a, b] = editors.map((e) => `@${e.handle}`);
  if (editors.length === 1) return `${a} is ${verb}`;
  if (editors.length === 2) return `${a} and ${b} are ${verb}`;
  return `${a} +${editors.length - 1} are ${verb}`;
}

export function EditorsBadge({ editors, also = false }: { editors: DocEditor[]; also?: boolean }) {
  if (editors.length === 0) return null;
  const label = editorsLabel(editors, also);
  return (
    <span
      role="status"
      title={editors.map((e) => e.display_name ? `${e.display_name} (@${e.handle})` : `@${e.handle}`).join(", ")}
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 6,
        minWidth: 0,
        maxWidth: "100%",
        padding: "2px 8px",
        borderRadius: 999,
        fontSize: 11,
        fontWeight: 600,
        color: "var(--color-blue)",
        background: "var(--color-blue-dim)",
        border: "1px solid var(--color-blue-glow)",
      }}
    >
      <span
        aria-hidden="true"
        className="editors-badge-dot"
        style={{ width: 6, height: 6, borderRadius: "50%", background: "var(--color-blue)", flexShrink: 0 }}
      />
      <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{label}</span>
    </span>
  );
}
