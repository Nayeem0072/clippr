import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

// The driver is a dependency of the backend package.
const { createClient } = createRequire(new URL("../../backend/package.json", import.meta.url))("@libsql/client");

/** Makes a paste's secret link expire now, in the database the dev backend uses (DB_PATH or pastebin.db). */
export async function expireLink(slug: string): Promise<void> {
  const file = process.env.DB_PATH ?? fileURLToPath(new URL("../../pastebin.db", import.meta.url));
  const db = createClient({ url: `file:${file}` });
  const r = await db.execute({
    sql: "UPDATE document_links SET expires_at = unixepoch() WHERE doc_id = (SELECT id FROM documents WHERE slug = ?)",
    args: [slug],
  });
  db.close();
  if (r.rowsAffected !== 1) throw new Error(`No secret link to expire for ${slug} in ${file}`);
}
