// Talk, the engine side: the conversation store, a proposal bound to a profile revision, Save applied ONCE inside the profile's own transaction, stale and cancelled proposals leaving the facts untouched,
// and a first profile (no name yet, no start gate) working before anything else is set up.
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const dir = path.dirname(fileURLToPath(import.meta.url));
const { openDb } = await import("../src/store/db.ts");
const { migrate } = await import("../src/store/migrate.ts");
const { MIGRATIONS } = await import("../src/store/schema.ts");
const P = await import("../src/store/profile-store.ts");
const TS = await import("../src/store/talk-store.ts");
const TC = await import("../src/store/talk-commit.ts");
const { profileRevision } = await import("../src/profile-patch.ts");
const { diffFacts, applyChanges, applyUndo, uiChanges } = await import("../src/talk-changes.ts");
const { emptyProfile2 } = await import("../src/profile-v2.ts");
const { migrateV1ToV2 } = await import("../src/profile-v2.ts");
let failures = 0; const ok = (n: string, c: boolean) => { if (!c) failures++; console.log((c ? "PASS " : "FAIL ") + n); };
const T0 = new Date("2026-03-01T10:00:00Z"), T1 = new Date("2026-03-02T10:00:00Z"), T2 = new Date("2026-03-03T10:00:00Z");
const fresh = () => { const db = openDb(":memory:"); migrate(db, MIGRATIONS); return db; };
const priya = JSON.parse(readFileSync(path.join(dir, "fixtures", "profile-priya.json"), "utf8"));
const seeded = () => { const db = fresh(); const r = P.saveProfileV2(db, migrateV1ToV2(priya, T0.toISOString()), T0); if (!r.ok) throw new Error(r.errors.join()); return db; };
const stored = (db: ReturnType<typeof fresh>) => { const r = P.loadProfileV2(db); if (r.status !== "ok") throw new Error("no profile"); return r.profile; };

ok("migration 8 makes the conversation tables", (() => { const db = fresh(); return db.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'").map((r) => r.name).filter((n) => n.startsWith("talk_")).sort().join() === "talk_messages,talk_proposals"; })());

{ // the transcript persists and is bounded
  const db = fresh(); TS.addMessage(db, { at: T0.toISOString(), role: "user", text: "I worked at Acme", files: ["cv.pdf"] }); TS.addMessage(db, { at: T1.toISOString(), role: "assistant", text: "Tell me more" });
  const m = TS.listMessages(db); ok("messages: kept in order with the file NAMES only", m.length === 2 && m[0].role === "user" && m[0].files[0] === "cv.pdf" && m[1].text === "Tell me more");
  for (let i = 0; i < 450; i++) TS.addMessage(db, { at: T1.toISOString(), role: "user", text: `m${i}` });
  ok("messages: only the newest 400 are kept", TS.listMessages(db).length === 400 && TS.listMessages(db).at(-1)!.text === "m449");
}
{ // a first profile: no name, no roles, nothing passes the start gate; Talk still works
  const db = fresh(), base = emptyProfile2(T0.toISOString());
  const pr = TC.proposeOps(db, base, [{ op: "addRole", title: "Chef", company: "Salt", start: { y: 2020, m: 1 }, end: "present" }, { op: "addSkill", name: "Knife skills" }], { quote: "I am a chef at Salt", now: T0 });
  ok("first profile: a proposal can be made before a name or anything else is saved", pr.ok);
  const r = pr.ok ? TC.commitProposal(db, pr.id, T1) : null; if (r && !r.ok) console.log(r);
  ok("first profile: Save writes the profile (a missing name does not stop it)", !!r && r.ok && r.saved >= 2 && stored(db).facts.roles[0].title === "Chef" && stored(db).facts.skills[0].meta.origin === "said");
  const p = stored(db); ok("provenance: origin said, trusted by the user's yes, with their words as the quote, accepted when they pressed Save", p.facts.roles[0].meta.trust === "trusted" && p.facts.roles[0].meta.quote === "I am a chef at Salt" && p.facts.roles[0].meta.acceptedAt === T1.toISOString());
}
{ // Save once, whatever happens next
  const db = seeded(), base = stored(db), rev0 = profileRevision(base);
  const pr = TC.proposeOps(db, base, [{ op: "addSkill", name: "Rust" }], { quote: "I know Rust", now: T1 }); if (!pr.ok) throw new Error(pr.detail);
  const view = TS.getProposal(db, pr.id)!;
  ok("proposal: bound to the revision it was made against, with the card words and nothing applied yet", view.baseRevision === rev0 && view.status === "pending" && view.view[0].after === "Rust" && view.view[0].before === null && !stored(db).facts.skills.some((s) => s.name === "Rust"));
  const a = TC.commitProposal(db, pr.id, T2), b = TC.commitProposal(db, pr.id, T2);
  ok("double Save: applied once, the second press says it was already saved", a.ok && !a.already && b.ok && b.already === true && stored(db).facts.skills.filter((s) => s.name === "Rust").length === 1);
  ok("a saved proposal keeps the words of its card and nothing else", TS.getProposal(db, pr.id)!.status === "saved" && TS.getProposal(db, pr.id)!.ops === null && TS.getProposal(db, pr.id)!.view.length === 1);
  ok("the profile's hard facts and preferences are exactly what they were", JSON.stringify(stored(db).locked) === JSON.stringify(base.locked) && JSON.stringify(stored(db).preferences) === JSON.stringify(base.preferences));
}
{ // stale: a form edit after the suggestion
  const db = seeded(), base = stored(db);
  const pr = TC.proposeOps(db, base, [{ op: "addSkill", name: "Rust" }], { quote: "I know Rust", now: T1 }); if (!pr.ok) throw new Error(pr.detail);
  const v1 = P.loadProfile(db); if (v1.status !== "ok") throw new Error("x"); v1.profile.skills.push({ name: "Go", status: "verified" }); ok("the form save works", P.saveProfile(db, v1.profile, T1).ok);
  const r = TC.commitProposal(db, pr.id, T2);
  ok("stale: refused with the clear message, nothing from the proposal written, the form edit kept", !r.ok && r.reason === "stale" && /changed after this was suggested/.test(r.message) && !stored(db).facts.skills.some((s) => s.name === "Rust") && stored(db).facts.skills.some((s) => s.name === "Go") && TS.getProposal(db, pr.id)!.status === "stale");
  const again = TC.commitProposal(db, pr.id, T2); ok("stale: pressing Save again is still refused", !again.ok && again.reason === "stale");
  const hard = stored(db); hard.locked.identity.city = "Elsewhere"; P.saveProfileV2(db, hard, T2);
  const pr2 = TC.proposeOps(db, stored(db), [{ op: "addSkill", name: "Zig" }], { quote: "Zig", now: T2 }); if (!pr2.ok) throw new Error("x");
  const h2 = stored(db); h2.locked.identity.city = "Another"; h2.preferences.location.current = "Another"; P.saveProfileV2(db, h2, T2);
  ok("a hard-fact or preference edit does NOT make a proposal stale", TC.commitProposal(db, pr2.id, T2).ok);
}
{ // Not this
  const db = seeded(), base = stored(db), before = JSON.stringify(stored(db));
  const pr = TC.proposeOps(db, base, [{ op: "removeSkill", name: base.facts.skills[0].name }], { quote: "drop it", now: T1 }); if (!pr.ok) throw new Error(pr.detail);
  const d = TC.discardProposal(db, pr.id, T2), p = TS.getProposal(db, pr.id)!;
  ok("Not this: the proposal is emptied (no ops, no changes, no card), the profile is untouched, and a later Save is refused", d.ok && p.status === "discarded" && p.ops === null && p.changes.length === 0 && p.view.length === 0 && JSON.stringify(stored(db)) === before && !TC.commitProposal(db, pr.id, T2).ok);
}
{ // atomic: if the consume step fails, the profile write is rolled back
  const db = seeded(), base = stored(db), before = JSON.stringify(stored(db));
  const pr = TC.proposeOps(db, base, [{ op: "addSkill", name: "Rust" }], { quote: "Rust", now: T1 }); if (!pr.ok) throw new Error(pr.detail);
  db.exec("CREATE TRIGGER block_consume BEFORE UPDATE ON talk_proposals WHEN NEW.status = 'saved' BEGIN SELECT RAISE(ABORT, 'disk full'); END;");
  let threw = false; try { TC.commitProposal(db, pr.id, T2); } catch { threw = true; }
  ok("atomic: when the proposal cannot be marked as used, the profile write is rolled back too", threw && JSON.stringify(stored(db)) === before && TS.getProposal(db, pr.id)!.status === "pending");
}
{ // staged attachment-style changes: diff, apply, undo, and a role removal that says what goes with it
  const db = seeded(), base = stored(db), role = base.facts.roles[0];
  const after = JSON.parse(JSON.stringify(base)); after.facts.roles.splice(0, 1); after.facts.skills.push({ name: "Rust", meta: { origin: "cv", trust: "review", addedAt: T1.toISOString(), sourceId: "src-1", section: "section 2 of 3" } }); after.sources.push({ id: "src-1", kind: "cv", label: "cv.pdf", addedAt: T1.toISOString(), textHash: "h", text: "THE FULL TEXT" });
  const ch = diffFacts(base, after), rm = ch.find((c) => c.kind === "role" && c.action === "remove")!;
  ok("diff: a removed role lists every achievement that goes with it", rm.affected!.length === role.bullets.length && role.bullets.length > 0);
  ok("diff: a source's full text is never carried", JSON.stringify(ch).indexOf("THE FULL TEXT") < 0 && ch.some((c) => c.kind === "source"));
  const ui = uiChanges(ch, base, () => "cv.pdf"); ok("card words: the skill shows where it came from (file and section) and that it needs a look", ui.some((u) => u.what === "Skill" && u.from === "cv.pdf, section 2 of 3" && u.needsLook));
  const pid = TS.createProposal(db, { at: T1.toISOString(), baseRevision: profileRevision(base), quote: "", kind: "files", ops: null, changes: ch, view: ui, notes: [], files: ["cv.pdf"] });
  const r = TC.commitProposal(db, pid, T2); const now = stored(db);
  ok("files: Save applies the staged changes once; the role and its achievements are gone, the skill is there with its file and section, and the CV's text was not stored", r.ok && !now.facts.roles.some((x) => x.id === role.id) && now.facts.skills.some((s) => s.name === "Rust" && s.meta.section === "section 2 of 3") && !now.sources.some((s) => s.text));
  const u = (now.log.at(-1)!.before as import("../src/talk-changes.ts").Change[]), back = applyUndo(now, u, { now: T2.toISOString() });
  ok("files: the undo recorded in the log brings back the role with the SAME ids, achievements and provenance", back.ok && JSON.stringify(back.profile.facts.roles.find((x) => x.id === role.id)) === JSON.stringify(role) && back.profile.facts.roles[0].id === role.id);
  const lone = applyChanges(base, [{ kind: "bullet", action: "edit", key: "nope", roleId: role.id, before: {}, after: {} }], { now: T2.toISOString() }); ok("apply: a change to something that no longer exists is refused whole", !lone.ok);
}
{ // a placeholder fact is never trusted, even when proposed as trusted
  const db = seeded(), base = stored(db), role = base.facts.roles[0];
  const pr = TC.proposeOps(db, base, [{ op: "addBullet", roleId: role.id, text: "Built the site at [link] for customers" }], { quote: "x", now: T1 }); if (!pr.ok) throw new Error(pr.detail);
  TC.commitProposal(db, pr.id, T2); const b = stored(db).facts.roles[0].bullets.find((x) => /\[link\]/.test(x.text))!;
  ok("placeholder rule: a fact that holds [link] is saved under review, never trusted", b.meta.trust === "review");
}
{ // "Not this" keeps nothing of the suggestion: not its notes about two CVs that disagree, not its file names
  const db = seeded(), base = stored(db);
  const pid = TS.createProposal(db, { at: T1.toISOString(), baseRevision: profileRevision(base), quote: "", kind: "files", ops: null, changes: [], view: [{ action: "add", what: "Skill", where: null, before: null, after: "Rust", affected: [], from: "cv.pdf", needsLook: false }], notes: ["To look at after saving: Your CVs disagree about the job title of Zeta Corp."], files: ["cv.pdf"] });
  TC.discardProposal(db, pid, T2); const d = TS.getProposal(db, pid)!;
  ok("Not this: the contradiction notes, the card and the file names are all gone from the stored proposal", d.status === "discarded" && d.notes.length === 0 && d.view.length === 0 && d.files.length === 0 && !JSON.stringify(TS.exportTalk(db)).includes("disagree"));
  const stale = TS.createProposal(db, { at: T1.toISOString(), baseRevision: "old", quote: "", kind: "files", ops: null, changes: [], view: [], notes: ["a note"], files: ["x.pdf"] }); TC.commitProposal(db, stale, T2);
  ok("a stale suggestion keeps nothing either", TS.getProposal(db, stale)!.status === "stale" && TS.getProposal(db, stale)!.notes.length === 0);
}
{ // a files suggestion and a typed-words suggestion from ONE send: the second is made against the profile as it will be after the first, so they can be saved in that order
  const db = seeded(), base = stored(db), role = base.facts.roles[0];
  const after = JSON.parse(JSON.stringify(base)); after.facts.skills.push({ name: "Rust", meta: { origin: "cv", trust: "trusted", addedAt: T1.toISOString(), sourceId: "src-1" } }); after.sources.push({ id: "src-1", kind: "cv", label: "CV cv.pdf", addedAt: T1.toISOString(), textHash: "h" });
  const ch = diffFacts(base, after), pid = TS.createProposal(db, { at: T1.toISOString(), baseRevision: profileRevision(base), quote: "", kind: "files", ops: null, changes: ch, view: [], notes: [], files: ["cv.pdf"] });
  const staged = applyChanges(base, ch, { now: T1.toISOString() }); if (!staged.ok) throw new Error("x");
  const second = TC.proposeOps(db, staged.profile, [{ op: "addBullet", roleId: role.id, text: "Led the Rust rewrite" }], { quote: "I led the Rust rewrite", now: T1, notes: ["Save the suggestion about your files first, then this one."] }); if (!second.ok) throw new Error(second.detail);
  ok("the second card (typed words) refuses to be saved first: it was made for the profile AFTER the files", !TC.commitProposal(db, second.id, T2).ok);
  const p2 = TS.createProposal(db, { at: T1.toISOString(), baseRevision: profileRevision(staged.profile), quote: "I led the Rust rewrite", kind: "said", ops: [{ op: "addBullet", roleId: role.id, text: "Led the Rust rewrite" }], changes: [], view: [], notes: [], files: [] });
  const a = TC.commitProposal(db, pid, T2), b = TC.commitProposal(db, p2, T2);
  ok("saved in order, both apply: the files first, then the typed words", a.ok && b.ok && stored(db).facts.skills.some((s) => s.name === "Rust") && stored(db).facts.roles[0].bullets.some((x) => x.text === "Led the Rust rewrite"));
}
console.log(failures === 0 ? "\nall talk-commit tests passed" : `\n${failures} talk-commit test(s) FAILED`); process.exit(failures === 0 ? 0 : 1);
