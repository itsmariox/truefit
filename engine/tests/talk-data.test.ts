// Talk's data: the conversation is part of "a copy of everything" and of the automatic backup (and comes back from both), an old export or backup without it still works, an attached file's text is
// never in either, "Delete jobs" keeps it and "Delete everything" removes it.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { strFromU8, unzipSync } from "fflate";
const dir = path.dirname(fileURLToPath(import.meta.url));
const { openStore, DB_FILE } = await import("../src/store/open.ts");
const X = await import("../src/store/export.ts");
const B = await import("../src/store/backup.ts");
const D = await import("../src/store/delete.ts");
const TS = await import("../src/store/talk-store.ts");
const TC = await import("../src/store/talk-commit.ts");
const P = await import("../src/store/profile-store.ts");
const { MemorySecretStore } = await import("../src/store/secrets.ts");
const { migrateV1ToV2 } = await import("../src/profile-v2.ts");
let failures = 0; const ok = (n: string, c: boolean) => { if (!c) failures++; console.log((c ? "PASS " : "FAIL ") + n); };
const priya = JSON.parse(readFileSync(path.join(dir, "fixtures", "profile-priya.json"), "utf8"));
const T = new Date("2026-03-01T10:00:00Z"), roots: string[] = [];
async function store() {
  const root = mkdtempSync(path.join(os.tmpdir(), "cvapp-talkdata-")); roots.push(root); const dataDir = path.join(root, "data", "x", "y"); mkdirSync(dataDir, { recursive: true });
  const o = await openStore(dataDir, { now: T }); if (o.status !== "ok") throw new Error(o.status);
  const jobsDir = path.join(dataDir, "jobs"); mkdirSync(jobsDir, { recursive: true });
  return { root, dataDir, db: o.db, jobsDir, backups: path.join(dataDir, "Backups") };
}
function chat(db: ReturnType<typeof Object>, tag: string) {
  const d = db as import("../src/store/db.ts").Db; P.saveProfileV2(d, migrateV1ToV2(priya, T.toISOString()), T);
  TS.addMessage(d, { at: T.toISOString(), role: "user", text: `${tag}: I led the rollout`, files: ["my-cv.pdf"] });
  const base = (P.loadProfileV2(d) as { profile: import("../src/profile-v2.ts").Profile2 }).profile;
  const saved = TC.proposeOps(d, base, [{ op: "addSkill", name: `Skill-${tag}` }], { quote: "q", now: T }); if (!saved.ok) throw new Error(saved.detail);
  TS.addMessage(d, { at: T.toISOString(), role: "assistant", text: "I suggest a skill", proposalId: saved.id }); TC.commitProposal(d, saved.id, T);
  const base2 = (P.loadProfileV2(d) as { profile: import("../src/profile-v2.ts").Profile2 }).profile;
  const waiting = TC.proposeOps(d, base2, [{ op: "addSkill", name: `Waiting-${tag}` }], { quote: "q", now: T }); if (!waiting.ok) throw new Error(waiting.detail);
  TS.addMessage(d, { at: T.toISOString(), role: "assistant", text: "and another", proposalId: waiting.id });
  return { saved: saved.id, waiting: waiting.id };
}
const texts = (db: import("../src/store/db.ts").Db) => TS.listMessages(db).map((m) => m.text);

// ---- a copy of everything ----
{ const a = await store(), ids = chat(a.db, "one"), zip = path.join(a.root, "all.zip");
  const r = await X.exportAll(a.db, a.jobsDir, zip, { now: T }); ok("export: made", r.ok);
  const files = unzipSync(new Uint8Array(readFileSync(zip))), talk = JSON.parse(strFromU8(files["talk.json"]));
  ok("export: talk.json holds the transcript, the file NAME only, and the saved card", talk.messages.length >= 3 && talk.messages[0].files[0] === "my-cv.pdf" && talk.proposals.find((p: { id: string }) => p.id === ids.saved).view[0].after === "Skill-one");
  ok("export: a suggestion still waiting is kept as an expired card with no content and no operations", talk.proposals.find((p: { id: string }) => p.id === ids.waiting).status === "expired" && talk.proposals.find((p: { id: string }) => p.id === ids.waiting).view.length === 0 && !/"ops"|"changes"/.test(strFromU8(files["talk.json"])));
  const b = await store(); TS.addMessage(b.db, { at: T.toISOString(), role: "user", text: "something older here" });
  const imp = await X.importExport({ zipFile: zip, db: b.db, jobsDir: b.jobsDir, backupsDir: b.backups, now: T, confirmReplace: true });
  ok("import: the conversation comes back and replaces the one that was there", imp.ok && texts(b.db).includes("one: I led the rollout") && !texts(b.db).includes("something older here") && TS.listProposals(b.db).filter((p) => p.status === "saved").length === 1 && TS.listProposals(b.db).some((p) => p.status === "expired"));
  // an archive made before conversations existed
  const empty = await store(); const z0 = path.join(empty.root, "old.zip"); await X.exportAll(empty.db, empty.jobsDir, z0, { now: T });
  ok("an export with no conversation has no talk.json", !unzipSync(new Uint8Array(readFileSync(z0)))["talk.json"]);
  const c = await store(); TS.addMessage(c.db, { at: T.toISOString(), role: "user", text: "here before the import" });
  const imp0 = await X.importExport({ zipFile: z0, db: c.db, jobsDir: c.jobsDir, backupsDir: c.backups, now: T, confirmReplace: true });
  ok("import of an old archive without a conversation works and leaves the conversation empty", imp0.ok && TS.listMessages(c.db).length === 0);
  for (const s of [a, b, empty, c]) s.db.close();
}
// ---- the automatic backup ----
{ const a = await store(); chat(a.db, "bk");
  const made = await B.createBackup(a.db, a.backups, { reason: "daily", now: T }); ok("backup: made, with the conversation inside", made.ok && "file" in made && /"talk"/.test(readFileSync(path.join(a.backups, (made as { file: string }).file), "utf8")));
  const file = (made as { file: string }).file; TS.clearTalk(a.db); ok("(the conversation is gone from the database before the restore)", TS.listMessages(a.db).length === 0);
  const rs = await B.restoreBackup(a.db, a.backups, file);
  ok("restore: the conversation is back (the waiting suggestion as an expired card)", rs.ok && texts(a.db).includes("bk: I led the rollout") && TS.listProposals(a.db).some((p) => p.status === "expired") && !TS.listProposals(a.db).some((p) => p.status === "pending"));
  // an older backup (no `talk` field) restores, and keeps the conversation that is here
  const raw = JSON.parse(readFileSync(path.join(a.backups, file), "utf8")); delete raw.payload.talk; const crypto = await import("node:crypto"); raw.sha256 = crypto.createHash("sha256").update(JSON.stringify(raw.payload)).digest("hex"); writeFileSync(path.join(a.backups, "backup-old-daily.json"), JSON.stringify(raw));
  const waiting = chat(a.db, "after").waiting; const rs2 = await B.restoreBackup(a.db, a.backups, "backup-old-daily.json");
  ok("restore of an older backup without a conversation works, keeps the conversation here and expires a waiting suggestion", rs2.ok && texts(a.db).includes("after: I led the rollout") && TS.getProposal(a.db, waiting)!.status === "expired");
  a.db.close();
}
// ---- delete ----
{ const a = await store(); chat(a.db, "del"); const secrets = new MemorySecretStore();
  const j = await D.deleteJobsAndCvs(a.db, a.jobsDir, { confirmed: true }); ok("Delete jobs keeps the conversation", j.ok && TS.listMessages(a.db).length >= 3);
  const r = await D.deleteEverything({ dataDir: a.dataDir, db: a.db, secrets, confirmed: true });
  ok("Delete everything removes the conversations with the database file", r.ok && !existsSync(path.join(a.dataDir, DB_FILE)) && !(existsSync(a.dataDir) && readdirSync(a.dataDir).some((n) => n.startsWith(DB_FILE))));
}
// ---- a profile Talk started (no name yet, one skill) is a valid thing to archive and restore ----
{ const a = await store(); const empty = (await import("../src/profile-v2.ts")).emptyProfile2(T.toISOString()); empty.facts.skills.push({ name: "Kubernetes", meta: { origin: "said", trust: "trusted", addedAt: T.toISOString() } });
  ok("the unfinished profile saves (no name)", P.saveProfileV2(a.db, empty, T, { allowEmptyName: true }).ok);
  TS.addMessage(a.db, { at: T.toISOString(), role: "user", text: "I use Kubernetes" });
  const made = await B.createBackup(a.db, a.backups, { reason: "change", now: T }), zip = path.join(a.root, "p.zip"), ex = await X.exportAll(a.db, a.jobsDir, zip, { now: T });
  ok("backup and export both write it", made.ok && "file" in made && ex.ok);
  const b = await store(); const rs = await B.restoreBackup(b.db, a.backups, (made as { file: string }).file);
  ok("restore from the backup works and brings the skill and the conversation back", rs.ok && (P.loadProfileV2(b.db) as { profile: import("../src/profile-v2.ts").Profile2 }).profile.facts.skills[0].name === "Kubernetes" && texts(b.db).includes("I use Kubernetes"));
  const c = await store(); const im = await X.importExport({ zipFile: zip, db: c.db, jobsDir: c.jobsDir, backupsDir: c.backups, now: T, confirmReplace: true });
  ok("import of the export works too", im.ok && (P.loadProfileV2(c.db) as { profile: import("../src/profile-v2.ts").Profile2 }).profile.facts.skills[0].name === "Kubernetes");
  for (const s of [a, b, c]) s.db.close();
}
// ---- the WHOLE conversation is archived ----
{ const a = await store(); const e0 = (await import("../src/profile-v2.ts")).emptyProfile2(T.toISOString()); e0.facts.skills.push({ name: "Go", meta: { origin: "said", trust: "trusted", addedAt: T.toISOString() } }); P.saveProfileV2(a.db, e0, T, { allowEmptyName: true });
  for (let i = 0; i < 133; i++) TS.addMessage(a.db, { at: T.toISOString(), role: "user", text: `historic-${i} ${"z".repeat(7500)}` });
  const made = await B.createBackup(a.db, a.backups, { reason: "change", now: T }); const zip = path.join(a.root, "w.zip"); await X.exportAll(a.db, a.jobsDir, zip, { now: T });
  const talk = JSON.parse(strFromU8(unzipSync(new Uint8Array(readFileSync(zip)))["talk.json"])), body = JSON.parse(readFileSync(path.join(a.backups, (made as { file: string }).file), "utf8")).payload.talk;
  ok("export: all 133 messages, the earliest included", talk.messages.length === 133 && talk.messages[0].text.startsWith("historic-0 "));
  ok("backup: all 133 messages when they fit, the earliest included, nothing omitted", body.messages.length === 133 && !body.omittedOlder);
  // a conversation too long for the backup's own limit: the oldest are left out, and it is SAID, in the file and in the restored conversation
  for (let i = 0; i < 270; i++) TS.addMessage(a.db, { at: T.toISOString(), role: "user", text: `later-${i} ${"q".repeat(7900)}` });
  const big = await B.createBackup(a.db, a.backups, { reason: "daily", now: new Date(T.getTime() + 1000) }); ok("a very long conversation still backs up", big.ok && "file" in big);
  const bb = JSON.parse(readFileSync(path.join(a.backups, (big as { file: string }).file), "utf8")).payload.talk; ok("the omission is counted in the file", bb.omittedOlder > 0 && bb.messages.length + bb.omittedOlder === 400);
  const r = await store(); await B.restoreBackup(r.db, a.backups, (big as { file: string }).file);
  ok("and said in the restored conversation itself", TS.listMessages(r.db)[0].text.includes("older messages were too long to fit in this copy"));
  // a conversation that cannot be read is an error, never a quietly smaller backup
  a.db.exec("ALTER TABLE talk_messages RENAME COLUMN id TO mid"); const failed = await B.createBackup(a.db, a.backups, { reason: "change", now: new Date(T.getTime() + 2000) }); const failedZip = await X.exportAll(a.db, a.jobsDir, path.join(a.root, "f.zip"), { now: T });
  ok("backup and export both fail with a message when the conversation cannot be read", !failed.ok && "error" in failed && /conversation could not be read/.test(failed.error) && !failedZip.ok && /conversation could not be read/.test((failedZip as { error: string }).error));
  a.db.close(); r.db.close();
}
{ // the backup taken just BEFORE the migration that creates the conversation tables (the database has none yet) is not an error
  const { openDb } = await import("../src/store/db.ts"); const { migrate } = await import("../src/store/migrate.ts"); const { MIGRATIONS } = await import("../src/store/schema.ts");
  const old = openDb(":memory:"); migrate(old, MIGRATIONS.slice(0, 7)); const e = (await import("../src/profile-v2.ts")).emptyProfile2(T.toISOString()); e.locked.identity.name = "Sam"; e.facts.skills.push({ name: "Go", meta: { origin: "typed", trust: "trusted", addedAt: T.toISOString() } }); P.saveProfileV2(old, e, T);
  const dir0 = mkdtempSync(path.join(os.tmpdir(), "cvapp-premig-")); roots.push(dir0); const r = await B.createBackup(old, dir0, { reason: "pre-migration", now: T });
  ok("a pre-migration backup of a version 7 database works (no conversation tables yet)", r.ok && "file" in r); old.close();
}
for (const r of roots) rmSync(r, { recursive: true, force: true });
console.log(failures === 0 ? "\nall talk-data tests passed" : `\n${failures} talk-data test(s) FAILED`); process.exit(failures === 0 ? 0 : 1);
