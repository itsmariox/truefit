// Save and "Not this" for a Talk proposal. ONE synchronous path from reading the stored profile to writing it (no await anywhere), and the recheck of the profile revision and the consuming of the proposal both happen
// INSIDE the profile save's own transaction: a second press, a restart or a form edit in between can never apply a proposal twice or on top of newer facts.
import type { Db } from "./db.ts";
import { loadProfileV2, saveProfileV2 } from "./profile-store.ts";
import { applyPatch, profileRevision, STALE_MESSAGE } from "../profile-patch.ts";
import { applyChanges, type Change } from "../talk-changes.ts";
import { emptyProfile2, type Profile2 } from "../profile-v2.ts";
import { addMessage, createProposal, getProposal, resolveProposal } from "./talk-store.ts";
import { diffFacts, uiChanges } from "../talk-changes.ts";
import type { PatchOp } from "../profile-patch.ts";

export type CommitResult =
  | { ok: true; saved: number; already?: false; warnings: string[] }
  | { ok: true; already: true; saved: 0; warnings: string[] }
  | { ok: false; reason: "stale" | "gone" | "refused"; message: string };
class Stale extends Error {}
export const ALREADY_SAVED = "Already saved.";
export const GONE = "This suggestion is no longer available.";

export function storedFacts(db: Db, now: Date): { status: "ok"; profile: Profile2 } | { status: "unreadable" } {
  const r = loadProfileV2(db);
  if (r.status === "ok") return { status: "ok", profile: r.profile };
  return r.status === "none" ? { status: "ok", profile: emptyProfile2(now.toISOString()) } : { status: "unreadable" };
}

export function commitProposal(db: Db, id: string, now: Date, o: { covers?: (cp: number) => boolean } = {}): CommitResult {
  const p = getProposal(db, id);
  if (!p) return { ok: false, reason: "gone", message: GONE };
  if (p.status === "saved") return { ok: true, already: true, saved: 0, warnings: [] };
  if (p.status === "stale") return { ok: false, reason: "stale", message: STALE_MESSAGE };
  if (p.status !== "pending") return { ok: false, reason: "gone", message: GONE };
  const at = now.toISOString(), cur = storedFacts(db, now);
  if (cur.status !== "ok") return { ok: false, reason: "refused", message: "Your saved profile can't be read, so nothing was changed." };
  const markStale = () => { try { resolveProposal(db, id, "stale", at); } catch { /* the message below still tells the person */ } return { ok: false as const, reason: "stale" as const, message: STALE_MESSAGE }; };
  if (profileRevision(cur.profile) !== p.baseRevision) return markStale();
  let next: Profile2, count = 0;
  if (p.ops) {
    const r = applyPatch(cur.profile, p.ops, "interviewer", { now: at, confirmation: { quote: p.quote, at }, expectRevision: p.baseRevision });
    if (!r.ok) return r.reason === "stale" ? markStale() : { ok: false, reason: "refused", message: r.detail };
    next = r.profile; count = r.touched.length;
  } else {
    const r = applyChanges(cur.profile, p.changes, { now: at });
    if (!r.ok) return { ok: false, reason: "refused", message: `${r.detail}. Nothing was saved.` };
    next = r.profile; count = p.changes.filter((c: Change) => c.kind !== "source").length;
    next.log = [...next.log, { at, actor: "import" as const, summary: `talk: ${count} change(s) from ${p.files.join(", ") || "attached files"}`, before: r.undo }].slice(-500);
  }
  let res;
  try {
    res = saveProfileV2(db, next, now, { covers: o.covers, allowEmptyName: true,
      beforeWrite: () => { const again = storedFacts(db, now); if (again.status !== "ok" || profileRevision(again.profile) !== p.baseRevision) throw new Stale(); if (getProposal(db, id)?.status !== "pending") throw new Stale(); },
      afterWrite: () => { if (!resolveProposal(db, id, "saved", at)) throw new Stale(); } });
  } catch (e) { if (e instanceof Stale) return getProposal(db, id)?.status === "saved" ? { ok: true, already: true, saved: 0, warnings: [] } : markStale(); throw e; }
  if (!res.ok) return { ok: false, reason: "refused", message: `${res.errors[0] ?? "That could not be saved."} Nothing was saved.` };
  try { addMessage(db, { at, role: "assistant", text: count === 1 ? "Saved. One change is in your profile." : `Saved. ${count} changes are in your profile.` }); } catch { /* the transcript line is a courtesy */ }
  return { ok: true, saved: count, warnings: res.warnings };
}

// "Not this": the proposal and any staged data from attached files are emptied; the conversation stays.
export function discardProposal(db: Db, id: string, now: Date): { ok: true; already?: boolean } | { ok: false; message: string } {
  const p = getProposal(db, id); if (!p) return { ok: false, message: GONE };
  if (p.status === "discarded") return { ok: true, already: true };
  if (p.status === "saved") return { ok: false, message: ALREADY_SAVED };
  resolveProposal(db, id, "discarded", now.toISOString()); // a stale or expired proposal is emptied too
  if (p.status === "stale" || p.status === "expired") db.run("UPDATE talk_proposals SET status = 'discarded', ops = NULL, changes = '[]', view = '[]' WHERE id = ?", id);
  return { ok: true };
}

// A proposal from the interviewer: the model's operations (already checked by code) are tried on a COPY of the stored profile, as if the person had said yes, so the card can show the exact before and after.
// Nothing is saved. The operations and the revision they were made for are kept; Save applies them again to the stored profile (which must still be at that revision).
export function proposeOps(db: Db, base: Profile2, ops: PatchOp[], o: { quote: string; now: Date; files?: string[]; notes?: string[] }): { ok: true; id: string; changes: number } | { ok: false; detail: string } {
  const at = o.now.toISOString(), r = applyPatch(base, ops, "interviewer", { now: at, confirmation: { quote: o.quote, at } });
  if (!r.ok) return { ok: false, detail: r.detail };
  const changes = diffFacts(base, r.profile);
  if (!changes.length) return { ok: false, detail: "nothing would change" };
  const id = createProposal(db, { at, baseRevision: profileRevision(base), quote: o.quote, kind: "said", ops, changes: [], view: uiChanges(changes, base), notes: o.notes ?? [], files: o.files ?? [] });
  return { ok: true, id, changes: changes.length };
}
