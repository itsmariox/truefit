// The saved conversation on My profile (Talk) and the suggestions it made. Everything is on this Mac, in the database (so a backup, an export and "Delete everything" cover it).
//  - A MESSAGE is what the person said (typed or dictated) or what Truefit answered, plus the NAMES of the files attached. The text of an attached file is never stored.
//  - A PROPOSAL is a list of changes to the profile's facts, waiting for the person's Save. It holds the changes (never a CV's full text), the words for the card, and the profile revision it was made for.
//    Save consumes it together with the profile write (one transaction, see commitProposal in talk-commit.ts); "Not this" empties it. A proposal is applied once.
import { randomUUID } from "node:crypto";
import type { Db } from "./db.ts";
import type { Change, UiChange } from "../talk-changes.ts";
import type { PatchOp } from "../profile-patch.ts";

export type TalkStatus = "pending" | "saved" | "discarded" | "stale" | "expired";
export type TalkMessage = { id: number; at: string; role: "user" | "assistant"; text: string; files: string[]; proposalId: string | null };
export type Proposal = { id: string; at: string; status: TalkStatus; baseRevision: string; quote: string; kind: "said" | "files"; ops: PatchOp[] | null; changes: Change[]; view: UiChange[]; notes: string[]; files: string[]; resolvedAt: string | null };
export const LIMITS = { messages: 400, messageChars: 8_000, notes: 40, files: 12, backupChars: 2_000_000 };

type MRow = { id: number; at: string; role: "user" | "assistant"; text: string; files: string; proposal_id: string | null };
type PRow = { id: string; at: string; status: TalkStatus; base_revision: string; quote: string; kind: string; ops: string | null; changes: string; view: string; notes: string; files: string; resolved_at: string | null };
const json = <T>(s: string | null | undefined, d: T): T => { try { return s ? (JSON.parse(s) as T) : d; } catch { return d; } };
const msg = (r: MRow): TalkMessage => ({ id: r.id, at: r.at, role: r.role, text: r.text, files: json<string[]>(r.files, []), proposalId: r.proposal_id });
const prop = (r: PRow): Proposal => ({ id: r.id, at: r.at, status: r.status, baseRevision: r.base_revision, quote: r.quote, kind: r.kind === "files" ? "files" : "said", ops: json<PatchOp[] | null>(r.ops, null), changes: json<Change[]>(r.changes, []), view: json<UiChange[]>(r.view, []), notes: json<string[]>(r.notes, []), files: json<string[]>(r.files, []), resolvedAt: r.resolved_at });

export function addMessage(db: Db, m: { at: string; role: "user" | "assistant"; text: string; files?: string[]; proposalId?: string | null }): number {
  const id = db.run("INSERT INTO talk_messages(at, role, text, files, proposal_id) VALUES (?, ?, ?, ?, ?)", m.at, m.role, m.text.slice(0, LIMITS.messageChars), JSON.stringify((m.files ?? []).slice(0, LIMITS.files)), m.proposalId ?? null).lastId;
  db.run("DELETE FROM talk_messages WHERE id <= (SELECT MAX(id) FROM talk_messages) - ?", LIMITS.messages); // the newest 400 messages are kept
  return id;
}
export const listMessages = (db: Db, limit = LIMITS.messages): TalkMessage[] => db.all<MRow>("SELECT * FROM (SELECT * FROM talk_messages ORDER BY id DESC LIMIT ?) ORDER BY id ASC", limit).map(msg);
export function createProposal(db: Db, p: { at: string; baseRevision: string; quote: string; kind: "said" | "files"; ops: PatchOp[] | null; changes: Change[]; view: UiChange[]; notes: string[]; files: string[] }): string {
  const id = randomUUID();
  db.run("INSERT INTO talk_proposals(id, at, status, base_revision, quote, kind, ops, changes, view, notes, files) VALUES (?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?)", id, p.at, p.baseRevision, p.quote.slice(0, 500), p.kind, p.ops ? JSON.stringify(p.ops) : null, JSON.stringify(p.changes), JSON.stringify(p.view), JSON.stringify(p.notes.slice(0, LIMITS.notes)), JSON.stringify(p.files.slice(0, LIMITS.files)));
  return id;
}
export const getProposal = (db: Db, id: string): Proposal | null => { const r = db.get<PRow>("SELECT * FROM talk_proposals WHERE id = ?", id); return r ? prop(r) : null; };
export const listProposals = (db: Db): Proposal[] => db.all<PRow>("SELECT * FROM talk_proposals ORDER BY at ASC, rowid ASC").map(prop);
// Resolving: only a PENDING proposal can be resolved, and only once (the row says how many it changed). `saved` keeps the words of the card (what was saved); anything else empties the proposal,
// including any staged data from attached files. Returns false when it was not pending (already saved, discarded or stale).
export function resolveProposal(db: Db, id: string, status: "saved" | "discarded" | "stale", now: string): boolean {
  const keep = status === "saved"; // a rejected suggestion keeps NOTHING: not its changes, its card, its notes about two CVs that disagree, or the names of the files it was read from
  return db.run(`UPDATE talk_proposals SET status = ?, resolved_at = ?, ops = NULL, changes = '[]'${keep ? "" : ", view = '[]', notes = '[]', files = '[]'"} WHERE id = ? AND status = 'pending'`, status, now, id).changes === 1;
}
export const pendingProposals = (db: Db): Proposal[] => listProposals(db).filter((p) => p.status === "pending");
export function clearTalk(db: Db): void { db.exec("DELETE FROM talk_messages; DELETE FROM talk_proposals;"); }

// ---------- export and backup ----------
// What a copy of everything holds: the transcript and the saved or discarded cards. A proposal still waiting is kept as an EXPIRED card with no content (its changes were made for the profile as it is
// NOW, which a restore replaces), and no file's text is ever included. Bounded so a long history can never stop a backup.
export type TalkExport = { messages: { at: string; role: "user" | "assistant"; text: string; files: string[]; proposalId: string | null }[]; proposals: { id: string; at: string; status: TalkStatus; quote: string; view: UiChange[]; notes: string[]; files: string[]; resolvedAt: string | null }[]; omittedOlder?: number };
// The whole conversation (at most the newest 400 messages the app keeps). A `maxChars` budget is for the automatic backup only, which has a size limit of its own: then the OLDEST messages are left out and the count is
// written into the copy (omittedOlder), never silently. A read error is NOT swallowed: it throws, and the caller says so.
export function exportTalk(db: Db, o: { maxChars?: number } = {}): TalkExport {
  // A database from before the conversation existed (the backup taken just BEFORE the migration that adds it) has no conversation: that is an empty one, not an error.
  if (!db.get("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'talk_messages'")) return { messages: [], proposals: [] };
  const all = listMessages(db); let keep = all, omitted = 0;
  if (o.maxChars !== undefined) { let size = 0; keep = []; for (const m of all.slice().reverse()) { size += m.text.length + 120; if (size > o.maxChars) break; keep.unshift(m); } omitted = all.length - keep.length; }
  const ids = new Set(keep.map((m) => m.proposalId).filter(Boolean));
  const proposals = listProposals(db).filter((p) => ids.has(p.id)).map((p) => ({ id: p.id, at: p.at, status: (p.status === "pending" ? "expired" : p.status) as TalkStatus, quote: "", view: p.status === "saved" ? p.view : [], notes: p.status === "saved" ? p.notes : [], files: p.files, resolvedAt: p.resolvedAt }));
  return { messages: keep.map(({ at, role, text, files, proposalId }) => ({ at, role, text, files, proposalId })), proposals, ...(omitted ? { omittedOlder: omitted } : {}) };
}
// A restore replaces the conversation (inside the caller's transaction). Anything that does not have the right shape is skipped, never trusted.
export function restoreTalk(db: Db, t: unknown): void {
  db.exec("DELETE FROM talk_messages; DELETE FROM talk_proposals;");
  const o = t as Partial<TalkExport> | null; if (!o || typeof o !== "object") return;
  const str = (x: unknown, n: number) => (typeof x === "string" ? x.slice(0, n) : ""), names = (x: unknown) => (Array.isArray(x) ? x.filter((y): y is string => typeof y === "string").slice(0, LIMITS.files).map((y) => y.slice(0, 200)) : []);
  const status = (x: unknown): TalkStatus => (x === "saved" || x === "discarded" || x === "stale" ? x : "expired");
  for (const p of Array.isArray(o.proposals) ? o.proposals.slice(0, LIMITS.messages) : []) { if (!p || typeof p.id !== "string") continue; db.run("INSERT OR IGNORE INTO talk_proposals(id, at, status, base_revision, quote, kind, ops, changes, view, notes, files, resolved_at) VALUES (?, ?, ?, '', '', 'said', NULL, '[]', ?, ?, ?, ?)", str(p.id, 80), str(p.at, 40), status(p.status), JSON.stringify(Array.isArray(p.view) ? p.view.slice(0, 200) : []), JSON.stringify(Array.isArray(p.notes) ? p.notes.slice(0, LIMITS.notes).map((n) => str(n, 600)) : []), JSON.stringify(names(p.files)), p.resolvedAt ? str(p.resolvedAt, 40) : null); }
  if (typeof o.omittedOlder === "number" && o.omittedOlder > 0) db.run("INSERT INTO talk_messages(at, role, text, files, proposal_id) VALUES (?, 'assistant', ?, '[]', NULL)", new Date().toISOString(), `${Math.floor(o.omittedOlder)} older message${o.omittedOlder === 1 ? " was" : "s were"} too long to fit in this copy and ${o.omittedOlder === 1 ? "is" : "are"} not here.`); // said plainly, in the conversation itself
  for (const m of Array.isArray(o.messages) ? o.messages.slice(-LIMITS.messages) : []) { if (!m || (m.role !== "user" && m.role !== "assistant")) continue; db.run("INSERT INTO talk_messages(at, role, text, files, proposal_id) VALUES (?, ?, ?, ?, ?)", str(m.at, 40), m.role, str(m.text, LIMITS.messageChars), JSON.stringify(names(m.files)), typeof m.proposalId === "string" ? m.proposalId.slice(0, 80) : null); }
}
