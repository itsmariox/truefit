// The durable list of every hard fact (name, email, phone, LinkedIn, GitHub, website) the person has EVER saved, on this Mac only, in the same database as the profile. It is append-only: a value is
// never removed when the profile changes, because an old address can still sit in an old ad, an old analysis or a recruiter's message. Every model-bound call masks the union of the current details and
// this history (see access/runtime.ts). It is updated on every profile save, import, restore and migration, and seeded at start-up from the current profile and every existing job snapshot (read only).
// Backups carry it (so a restore keeps the protection); the "export everything" zip carries it too (the export already holds the contact details in profile.json). "Delete everything" removes the database, and with it this list.
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import type { Db } from "./db.ts";
import type { OwnFacts } from "../persona.ts";

export const KINDS = ["name", "email", "phone", "linkedin", "github", "website"] as const;
export type HistoryRow = { kind: string; value: string; first_seen: string };
const clean = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "");

const ensure = (db: Db) => db.exec("CREATE TABLE IF NOT EXISTS identity_history (kind TEXT NOT NULL, value TEXT NOT NULL, first_seen TEXT NOT NULL, PRIMARY KEY (kind, value));"); // the migration makes it; this keeps a database opened by hand (a test, a restore) from ever failing a save
export function recordFacts(db: Db, facts: OwnFacts & { links?: string[] }, now: Date): void {
  const at = now.toISOString(), rows: [string, string][] = [];
  for (const k of KINDS) { const v = clean((facts as Record<string, unknown>)[k]); if (v.length >= 2) rows.push([k, v]); }
  for (const l of facts.links ?? []) { const v = clean(l); if (v.length >= 4) rows.push(["website", v]); }
  if (!rows.length) return;
  const write = () => { ensure(db); for (const [k, v] of rows) db.run("INSERT OR IGNORE INTO identity_history(kind, value, first_seen) VALUES (?, ?, ?)", k, v, at); };
  try { db.transaction(write); } catch { write(); } // already inside a transaction (a save): just write
}
// One OwnFacts per value, so each is masked on its own.
export function loadHistory(db: Db): OwnFacts[] {
  try { return db.all<HistoryRow>("SELECT kind, value, first_seen FROM identity_history ORDER BY first_seen, kind, value").map((r) => ({ [r.kind]: r.value }) as OwnFacts); } catch { return []; }
}
export const exportHistory = (db: Db): HistoryRow[] => { try { return db.all<HistoryRow>("SELECT kind, value, first_seen FROM identity_history ORDER BY first_seen, kind, value"); } catch { return []; } };
export function importHistory(db: Db, rows: unknown, now: Date): number {
  if (!Array.isArray(rows)) return 0; let n = 0;
  const write = () => { ensure(db); for (const r of rows as HistoryRow[]) { const v = clean(r?.value); if ((KINDS as readonly string[]).includes(r?.kind) && v.length >= 2) { db.run("INSERT OR IGNORE INTO identity_history(kind, value, first_seen) VALUES (?, ?, ?)", r.kind, v, typeof r.first_seen === "string" ? r.first_seen : now.toISOString()); n++; } } };
  try { db.transaction(write); } catch { write(); } return n;
}
// Start-up: every existing job snapshot (and the current profile) is read, nothing is written to a job folder.
export async function seedFromJobs(db: Db, jobsDir: string, now: Date): Promise<number> {
  let n = 0;
  for (const f of await readdir(jobsDir).catch(() => [] as string[])) {
    try {
      const snap = JSON.parse(await readFile(path.join(jobsDir, f, "profile-snapshot.json"), "utf8")) as { identity?: OwnFacts }; // the old and the new snapshot shapes both keep their details under `identity`
      if (snap?.identity) { recordFacts(db, snap.identity, now); n++; }
    } catch { /* a job without a readable snapshot has nothing to add */ }
  }
  return n;
}
