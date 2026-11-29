// The durable list of every hard fact (name, email, phone, LinkedIn, GitHub, website) the person has EVER saved, on this Mac only, in the same database as the profile. It is append-only: a value is
// never removed when the profile changes, because an old address can still sit in an old ad, an old analysis or a recruiter's message. Every model-bound call masks the union of the current details and
// this history (see access/runtime.ts). It is updated on every profile save, import, restore and migration, and seeded at start-up from the current profile and every existing job snapshot (read only).
// Equivalent values are ONE value (case-folded names and emails, digit-normalised phones, links without scheme/www/trailing slash), so duplicates and case variants add no rows; nothing is ever evicted.
// Backups carry it (so a restore keeps the protection); the "export everything" zip carries it too (the export already holds the contact details in profile.json). "Delete everything" removes the database, and with it this list.
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import type { Db } from "./db.ts";
import { normaliseFact, type OwnFacts } from "../persona.ts";

export const KINDS = ["name", "email", "phone", "linkedin", "github", "website"] as const;
export type HistoryRow = { kind: string; value: string; first_seen: string };
export const MAX_VALUE = 2000, MAX_ROWS = 200_000; // the limits an archive is checked against (and the ones the messages quote)
const MIN: Record<string, number> = { name: 2, email: 5, phone: 7, linkedin: 4, github: 4, website: 4 };
// The ONE rule for every path (a profile save, an import, a restore, the seeding): the value is normalised (trimmed, case-folded...) FIRST, then measured. Too short to mean anything: ignored. Over the limit: refused (see tooLong).
// MAX_VALUE is what a NEW hard fact may be (profile saves refuse more). HARD_MAX is what the list will HOLD: a value that is already stored (an older build allowed any length) is protected whatever its length
// up to this cap, through shortening, removal, restart, backups and exports. Past the cap nothing can be guaranteed, so the operation is refused (never silently filtered).
export const HARD_MAX = 100_000;
const keep = (kind: string, raw: unknown, max = HARD_MAX): string => { if (typeof raw !== "string" || raw.length > MAX_RAW) return ""; const v = normaliseFact(kind, raw); return v.length >= (MIN[kind] ?? 99) && v.length <= max && (kind !== "email" || v.includes("@")) ? v : ""; };
export const MAX_RAW = 1_000_000;
export const tooLong = (kind: string, raw: unknown, max = MAX_VALUE): boolean => typeof raw === "string" && (raw.length > MAX_RAW || normaliseFact(kind, raw).length > max);
export class PrivacyListError extends Error { constructor(message: string) { super(message); this.name = "PrivacyListError"; } }
export const PRIVACY_SAVE_MESSAGE = "Truefit couldn't save because its privacy list can't be read. Your saved profile is safe and nothing was sent. Restart the app; if this keeps happening, restore a backup in Settings > Your data.";
export const TOO_LONG_MESSAGE = (what: string) => `This ${what} is too long to save (the limit is ${MAX_VALUE.toLocaleString("en-GB")} characters). Shorten it under Hard facts.`;

// Writes without opening a transaction of its own: call it inside the caller's transaction so a failure rolls everything back together. Throws on a database error.
export function writeRows(db: Db, rows: { kind: string; value: string; first_seen: string }[]): void {
  // The table is made ONLY by the migration. If it is missing, this throws and the save fails: a table made here would look complete while the values it once held are gone.
  for (const r of rows) db.run("INSERT OR IGNORE INTO identity_history(kind, value, first_seen) VALUES (?, ?, ?)", r.kind, r.value, r.first_seen);
}
const rowsOf = (facts: OwnFacts & { links?: string[] }, now: Date): HistoryRow[] => {
  const at = now.toISOString(), out: HistoryRow[] = [];
  const add = (k: string, raw: unknown) => { if (tooLong(k, raw, HARD_MAX)) throw new PrivacyListError(`a ${k} over ${HARD_MAX} characters cannot be kept in the privacy list`); const v = keep(k, raw); if (v) out.push({ kind: k, value: v, first_seen: at }); }; // over the cap: refused, never silently filtered
  for (const k of KINDS) add(k, (facts as Record<string, unknown>)[k]);
  for (const l of facts.links ?? []) add("website", l);
  return out;
};
// The hard facts of ANY stored profile document (the v2 shape, or the older v1 view): every one of them goes into the list, whatever its length (up to HARD_MAX).
export function factsOfDoc(doc: unknown): OwnFacts & { links?: string[] } {
  const d = doc as { locked?: { identity?: { name?: string }; contact?: { email?: string; phone?: string; linkedin?: string; github?: string; website?: string; links?: string[] } }; identity?: OwnFacts };
  if (d?.locked) { const c = d.locked.contact ?? {}; return { name: d.locked.identity?.name, email: c.email, phone: c.phone, linkedin: c.linkedin, github: c.github, website: c.website, links: c.links }; }
  return d?.identity ?? {};
}
// What is stored RIGHT NOW (the profile row): called before anything replaces it, and at start-up.
export function recordStoredProfile(db: Db, now: Date): void {
  const row = db.get<{ doc: string }>("SELECT doc FROM profile WHERE id = 1"); if (!row) return;
  let doc: unknown; try { doc = JSON.parse(row.doc); } catch { return; }
  recordFactsStrict(db, factsOfDoc(doc), now);
}
// An incoming profile (a restore, an import): its hard facts must be holdable BEFORE anything changes. Returns the problems (empty = fine).
export function incomingProfileProblems(doc: unknown): string[] {
  const f = factsOfDoc(doc), out: string[] = [];
  for (const k of KINDS) if (tooLong(k, (f as Record<string, unknown>)[k], HARD_MAX)) out.push(`a ${k} in this profile is over ${HARD_MAX.toLocaleString("en-GB")} characters (too long to save)`);
  for (const l of f.links ?? []) if (tooLong("website", l, HARD_MAX)) out.push(`a link in this profile is over ${HARD_MAX.toLocaleString("en-GB")} characters (too long to save)`);
  return [...new Set(out)];
}
// The size check every SAVE of the profile makes (see profile-store.ts): a hard fact that cannot be kept in the privacy list is refused, never saved unprotected.
export function hardFactSizeProblems(f: OwnFacts & { links?: string[] }): string[] {
  const out: string[] = [], what: Record<string, string> = { name: "name", email: "email address", phone: "phone number", linkedin: "link", github: "link", website: "link" };
  for (const k of KINDS) if (tooLong(k, (f as Record<string, unknown>)[k])) out.push(TOO_LONG_MESSAGE(what[k]));
  for (const l of f.links ?? []) if (tooLong("website", l)) out.push(TOO_LONG_MESSAGE("link"));
  return [...new Set(out)];
}
// Records the values of one set of hard facts. STRICT inside the caller's transaction (a write failure throws and rolls the save back).
export function recordFactsStrict(db: Db, facts: OwnFacts & { links?: string[] }, now: Date): void { try { writeRows(db, rowsOf(facts, now)); } catch (e) { throw new PrivacyListError((e as Error).message); } }
// The same, for callers that are not in a transaction.
export function recordFacts(db: Db, facts: OwnFacts & { links?: string[] }, now: Date): void { const rows = rowsOf(facts, now); if (!rows.length) return; try { db.transaction(() => writeRows(db, rows)); } catch { writeRows(db, rows); } }

// STRICT read: a failed read throws (it is NOT the same as an empty list: callers fail closed). Values come back normalised and deduplicated, one OwnFacts per value.
export function readHistory(db: Db): OwnFacts[] {
  const seen = new Set<string>(), out: OwnFacts[] = [];
  for (const r of db.all<HistoryRow>("SELECT kind, value, first_seen FROM identity_history ORDER BY first_seen, kind, value")) { const v = keep(r.kind, r.value) || (typeof r.value === "string" ? normaliseFact(r.kind, r.value) : ""); if (v && !seen.has(`${r.kind}\n${v}`)) { seen.add(`${r.kind}\n${v}`); out.push({ [r.kind]: v } as OwnFacts); } }
  return out;
}
export function loadHistory(db: Db): OwnFacts[] { try { return readHistory(db); } catch { return []; } } // for callers (tests, tools) that accept an empty answer
// For an archive (a backup, an export): STRICT. A database that has the list (format 7 or later) and cannot read it fails the archive; nothing is written without it. An older database has no list yet.
export const HISTORY_FORMAT = 7;
export const exportHistory = (db: Db): HistoryRow[] => { if (db.version() < HISTORY_FORMAT) return []; return db.all<HistoryRow>("SELECT kind, value, first_seen FROM identity_history ORDER BY first_seen, kind, value"); };
// Checks a history file BEFORE anything is imported: shape and sizes. Returns the rows to write (normalised, deduplicated) or the reason it is refused.
export function validateHistory(rows: unknown, now: Date): { ok: true; rows: HistoryRow[] } | { ok: false; reason: string } {
  if (rows === undefined || rows === null) return { ok: true, rows: [] };
  if (!Array.isArray(rows)) return { ok: false, reason: "the privacy list is not a list" };
  if (rows.length > MAX_ROWS) return { ok: false, reason: "the privacy list is too long" };
  const seen = new Set<string>(), out: HistoryRow[] = [];
  for (const r of rows as Record<string, unknown>[]) {
    if (!r || typeof r !== "object" || typeof r.kind !== "string" || !(KINDS as readonly string[]).includes(r.kind) || typeof r.value !== "string") return { ok: false, reason: "the privacy list has an entry that is not valid" };
    if (r.first_seen !== undefined && (typeof r.first_seen !== "string" || r.first_seen.length > 40)) return { ok: false, reason: "the privacy list has an entry that is not valid" };
    if (tooLong(r.kind, r.value, HARD_MAX)) return { ok: false, reason: `the privacy list has a value over ${HARD_MAX} characters` }; // measured AFTER normalising (trimming), and refused, never silently cut
    const v = keep(r.kind, r.value); if (!v) continue; // too short to mean anything: ignored, not an error
    const key = `${r.kind}\n${v}`; if (seen.has(key)) continue; seen.add(key); out.push({ kind: r.kind, value: v, first_seen: typeof r.first_seen === "string" ? r.first_seen : now.toISOString() });
  }
  return { ok: true, rows: out };
}
// KNOWN INCOMPLETE: a recognised hard fact (a profile or a job snapshot) that could not be recorded (over the cap, or a write failure). While any is outstanding nothing is sent to any model.
// Held per open database; start-up (and each re-check) rebuilds it, so it is true again after a restart until the value is gone or fits.
const incomplete = new WeakMap<Db, Set<string>>();
export const markIncomplete = (db: Db, why: string): void => { let s = incomplete.get(db); if (!s) incomplete.set(db, (s = new Set())); s.add(why); };
export const clearIncomplete = (db: Db): void => { incomplete.delete(db); };
export const isIncomplete = (db: Db): boolean => (incomplete.get(db)?.size ?? 0) > 0;
// Start-up: every existing job snapshot (and the current profile) is read, nothing is written to a job folder.
export async function seedFromJobs(db: Db, jobsDir: string, now: Date): Promise<number> {
  let n = 0;
  for (const f of await readdir(jobsDir).catch(() => [] as string[])) {
    try {
      const snap = JSON.parse(await readFile(path.join(jobsDir, f, "profile-snapshot.json"), "utf8")) as { identity?: OwnFacts }; // the old and the new snapshot shapes both keep their details under `identity`
      if (snap?.identity) { try { recordFacts(db, snap.identity, now); n++; } catch { markIncomplete(db, `job ${f}`); } } // recognised facts that cannot be recorded: the list is known incomplete (sends are blocked)
    } catch { /* a job without a readable snapshot has nothing to add */ }
  }
  return n;
}
