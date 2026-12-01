// Talk (My profile): the conversation, the Interviewer and attached CVs, for the main process. No Electron import. Everything the model sees is masked first (the privacy list, with every earlier value, and
// the contact-detail patterns), through runtime.maskFor, BEFORE any cut; every call goes through runtime.runnerFor (the access, privacy-list and service rules of every other call).
// The renderer never holds a proposal: it asks to Save or discard one by id, and the engine rechecks the profile revision and consumes the proposal inside the profile's own transaction.
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { PauseKind } from "../../../../engine/src/access/messages.ts";
import { PRIVACY_STOPPED_MESSAGE, type createAccessRuntime } from "../../../../engine/src/access/runtime.ts";
import { EXIT } from "../../../../engine/src/agents/errors.ts";
import { maskContacts } from "../../../../engine/src/persona.ts";
import { emptyProfile, type Profile } from "../../../../engine/src/profile.ts";
import { profileRevision } from "../../../../engine/src/profile-patch.ts";
import type { Profile2 } from "../../../../engine/src/profile-v2.ts";
import type { Db } from "../../../../engine/src/store/db.ts";
import { addMessage, createProposal, getProposal, listMessages, listProposals, type Proposal } from "../../../../engine/src/store/talk-store.ts";
import { commitProposal, discardProposal, proposeOps, storedFacts } from "../../../../engine/src/store/talk-commit.ts";
import { interviewerInput, opsFromModel } from "../../../../engine/src/talk-interviewer.ts";
import { MAX_FILES, stageFiles } from "../../../../engine/src/talk-attach.ts";
import type { UiChange } from "../../../../engine/src/talk-changes.ts";

type Runtime = ReturnType<typeof createAccessRuntime>;
export type TalkFile = { name: string; text: string };
export type UiProposal = { id: string; status: Proposal["status"]; changes: UiChange[]; notes: string[]; files: string[] };
export type UiTalkMessage = { id: number; role: "user" | "assistant"; text: string; files: string[]; proposal: UiProposal | null };
export type TalkView = { messages: UiTalkMessage[]; busy: boolean };
export type SendResult = { ok: true } | { ok: false; reason: "busy" | "empty" | "privacy" | "claude" | "cancelled"; kind?: PauseKind | "setup" | "isolation" | "other" };
export type SaveResult = { ok: true; already: boolean; saved: number } | { ok: false; reason: "stale" | "gone" | "refused"; message: string };
const STOPPED = -1;
export const TALK_LIMITS = { text: 8_000, files: MAX_FILES };

const kindOf = (code: number): PauseKind | "setup" | "isolation" | "other" => (code === EXIT.auth ? "auth" : code === EXIT.rate_limit ? "rate_limit" : code === EXIT.unavailable ? "unavailable" : code === EXIT.account ? "account" : code === EXIT.setup ? "setup" : code === EXIT.isolation ? "isolation" : "other");

export function createTalk(d: { db: Db; runtime: Runtime; now: () => Date; tmpDir?: string; currentProfile: () => Profile | null; covers?: (cp: number) => boolean; afterSave: () => void; log?: (l: string) => void }) {
  let busy = false, cancelled = false;
  const toUi = (p: Proposal | null): UiProposal | null => (p ? { id: p.id, status: p.status, changes: p.view, notes: p.notes, files: p.files } : null);
  const view = (): TalkView => {
    const props = new Map(listProposals(d.db).map((p) => [p.id, p] as const));
    return { busy, messages: listMessages(d.db).map((m) => ({ id: m.id, role: m.role, text: m.text, files: m.files, proposal: toUi(m.proposalId ? (props.get(m.proposalId) ?? null) : null) })) };
  };
  const say = (text: string, proposalId?: string | null, files?: string[]) => addMessage(d.db, { at: d.now().toISOString(), role: "assistant", text, proposalId, files });
  // One model call in its own private folder (the runner writes a service marker into it), always removed afterwards.
  async function call(role: "importer" | "interviewer", base: Profile, write: (dir: string) => Promise<void>, out: string, stopped: () => boolean): Promise<{ ok: true; answer: any } | { ok: false; code: number }> {
    if (stopped()) return { ok: false, code: STOPPED }; // checked RIGHT before dispatch
    const dir = await mkdtemp(path.join(d.tmpDir ?? os.tmpdir(), "cvapp-talk-"));
    try {
      await write(dir);
      if (stopped()) return { ok: false, code: STOPPED };
      const r = await d.runtime.runnerFor(base)(dir, role);
      if (r.code !== 0) return { ok: false, code: r.code };
      return { ok: true, answer: JSON.parse(await readFile(path.join(dir, out), "utf8")) };
    } catch { return { ok: false, code: EXIT.setup as number }; } finally { await rm(dir, { recursive: true, force: true }); }
  }

  // `skipped`: files the caller could not read, each named with the reason (shown to the person, never dropped quietly). `stopped`: true once the person pressed Stop, even while the files were still being read.
  async function send(input: { text: string; files: TalkFile[]; skipped?: string[]; stopped?: () => boolean }): Promise<SendResult> {
    const typed = input.text.trim(), text = typed.slice(0, TALK_LIMITS.text) /* what is shown and stored; the model gets the FULL text masked, then cut */, tooLong = typed.length > TALK_LIMITS.text, files = input.files.slice(0, TALK_LIMITS.files), skipped = input.skipped ?? [];
    if (busy) return { ok: false, reason: "busy" };
    if (!typed && !files.length) return { ok: false, reason: "empty" };
    busy = true; cancelled = false;
    const stopNow = () => cancelled || !!input.stopped?.();
    try {
      if (stopNow()) return { ok: false, reason: "cancelled" }; // stopped before anything was sent or saved: nothing to say
      const baseV1: Profile = d.currentProfile() ?? emptyProfile();
      const mask = await d.runtime.maskFor(baseV1); // the privacy list, every earlier value included; null = it cannot be trusted, nothing is sent
      if (!mask) return { ok: false, reason: "privacy" };
      const m = (t: string) => maskContacts(mask(t)); // the privacy list AND any email, phone or LinkedIn link: applied to EVERY piece of text, whole, before it is cut
      const stored = storedFacts(d.db, d.now()); if (stored.status !== "ok") return { ok: false, reason: "claude", kind: "other" };
      const base2: Profile2 = stored.profile, now = d.now();
      const history = listMessages(d.db).map((x) => ({ role: x.role, text: m(x.text) })); // the scrollback is masked too, before it is cut to the last few messages
      if (stopNow()) return { ok: false, reason: "cancelled" };
      addMessage(d.db, { at: now.toISOString(), role: "user", text: text || "(attached files)", files: files.map((f) => f.name) });
      if (tooLong) say(`Your message was long, so I read the first ${TALK_LIMITS.text.toLocaleString("en-GB")} characters.`);
      let fatal = null as number | null, base3: Profile2 = base2, filesProposal = false;
      if (files.length) {
        const r = await stageFiles({ base: base2, files: files.map((f) => ({ name: f.name, raw: f.text })), now, mask, skipped, cancelled: () => stopNow() || fatal !== null,
          extract: async (section, at) => {
            const c = await call("importer", baseV1, (dir) => writeFile(path.join(dir, "cv-source.txt"), section, { mode: 0o600 }), "import.json", stopNow);
            if (c.ok) return { ok: true, raw: c.answer };
            if (c.code !== EXIT.timeout && c.code !== EXIT.other && c.code !== STOPPED) fatal ??= c.code; // not signed in, a limit, unavailable...: every further part would fail the same way
            void at; return { ok: false };
          } });
        if (r.status === "cancelled") {
          if (fatal !== null) { say("I couldn't read your files, so nothing was changed."); return { ok: false, reason: "claude", kind: kindOf(fatal) }; }
          say("Stopped. Nothing was changed."); return { ok: false, reason: "cancelled" };
        }
        const notes = [...r.notes, ...r.failed.map((f) => `Part of ${f} could not be read, so some of it may be missing. Attach the file again to retry.`)];
        if (r.nothing) say(`I read ${r.files.join(", ") || "your files"} but found nothing new to add.${notes.length ? " " + notes.join(" ") : ""}`);
        else { const id = createProposal(d.db, { at: now.toISOString(), baseRevision: profileRevision(base2), quote: "", kind: "files", ops: null, changes: r.changes, view: r.view, notes, files: r.files }); say(`I read ${r.files.join(", ")}. Here is what I would add. Nothing is saved until you press Save.`, id, r.files); filesProposal = true; base3 = r.staged; }
        if (!typed) return { ok: true };
      } else if (skipped.length) say(`Some files were not read: ${skipped.join(". ")}.`);
      // The typed words are read in the same send, against the profile AS IT WILL BE once the files' suggestion is saved (so both can be saved, in that order).
      const input2 = interviewerInput(base3, history, typed, now); // the whole typed text: it is masked whole below and only THEN cut
      const masked = { ...input2, facts: m(input2.facts), review: m(input2.review), message: m(input2.message).slice(0, TALK_LIMITS.text) }; // every block masked whole here too; the runner masks each block again
      if (stopNow()) { say("Stopped. Nothing was changed."); return { ok: false, reason: "cancelled" }; }
      const c = await call("interviewer", baseV1, (dir) => writeFile(path.join(dir, "talk-input.json"), JSON.stringify(masked), { mode: 0o600 }), "interview.json", stopNow);
      if (stopNow()) { say("Stopped. Nothing was changed."); return { ok: false, reason: "cancelled" }; }
      if (!c.ok) { say("I couldn't answer just now, so nothing was changed."); return { ok: false, reason: "claude", kind: kindOf(c.code) }; }
      const got = opsFromModel(c.answer), reply = m(got.reply).slice(0, 1200); // the reply is masked in FULL and only then cut: a long private address cut in half would no longer be recognised when it comes back as context
      if (!got.ops.length) { say(reply || "Tell me a little more."); return { ok: true }; }
      const pr = proposeOps(d.db, base3, got.ops, { quote: text.slice(0, 500), now, notes: filesProposal ? ["Save the suggestion about your files first, then this one."] : [] });
      if (!pr.ok) { say(`${reply || "I have a suggestion."} I could not turn it into a change: ${pr.detail}.`); return { ok: true }; }
      say(reply || "Here is what I would change. Nothing is saved until you press Save.", pr.id); return { ok: true };
    } finally { busy = false; }
  }
  return {
    view, send,
    cancel(): boolean { if (!busy) return false; cancelled = true; return true; },
    save(id: string): SaveResult {
      const r = commitProposal(d.db, id, d.now(), { covers: d.covers });
      if (!r.ok) return r;
      if (!r.already) d.afterSave();
      return { ok: true, already: !!r.already, saved: r.saved };
    },
    discard(id: string): { ok: boolean; message?: string } { const r = discardProposal(d.db, id, d.now()); return r.ok ? { ok: true } : { ok: false, message: r.message }; },
    privacyMessage: PRIVACY_STOPPED_MESSAGE,
    proposal: (id: string) => getProposal(d.db, id),
  };
}
