// Phase 2e: backups, restore, and opening the data folder (integrity check, backup before upgrade, recovery). Real files in temp folders; fixtures only.
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
const dir = path.dirname(fileURLToPath(import.meta.url));
const { openDb } = await import("../src/store/db.ts");
const { migrate } = await import("../src/store/migrate.ts");
const { MIGRATIONS } = await import("../src/store/schema.ts");
const { saveProfile, loadProfile } = await import("../src/store/profile-store.ts");
const { setSettings, getSettings } = await import("../src/store/settings-store.ts");
const B = await import("../src/store/backup.ts");
const { openStore, recoverFromBackup, DB_FILE, BACKUPS_DIR } = await import("../src/store/open.ts");
type Prof = import("../src/profile.ts").Profile;
type BackupReasonT = import("../src/store/backup.ts").BackupReason;
const canon = (x: unknown): string => JSON.stringify(x, (_k, v) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, v[k]])) : v)); // content equality, key order ignored (profiles go through schema v2)
let failures = 0;
const ok = (n: string, c: boolean) => { if (!c) failures++; console.log((c ? "PASS " : "FAIL ") + n); };
const priya: Prof = JSON.parse(readFileSync(path.join(dir, "fixtures", "profile-priya.json"), "utf8"));
const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x));
const at = (h: number) => new Date(Date.UTC(2026, 10, 17, 0, 0, 0) + h * 3600_000);
const roots: string[] = [];
const fresh = () => { const d = mkdtempSync(path.join(os.tmpdir(), "cvapp-bk-")); roots.push(d); return d; };
const seeded = () => { const db = openDb(":memory:"); migrate(db, MIGRATIONS); saveProfile(db, priya, at(0)); setSettings(db, { tone: "concise", accent: "plum", "telegram.chatId": 42 }, at(0)); return db; };
let bump = 0; const touch = (db: ReturnType<typeof openDb>) => { setSettings(db, { "telegram.chatId": 1000 + ++bump }, at(0)); }; // changes the data so the next backup is not an unchanged copy
const mode = (p: string) => statSync(p).mode & 0o777;

// ---------- creating, listing, pruning ----------
{
  const d = fresh(), bdir = path.join(d, "Backups"), empty = openDb(":memory:"); migrate(empty, MIGRATIONS);
  const r0 = await B.createBackup(empty, bdir, { reason: "daily", now: at(0) });
  ok("an empty database makes no backup (nothing to back up), and no folder is created for nothing", "skipped" in r0 && !existsSync(bdir));
  const db = seeded(); db.run("INSERT INTO jobs(folder,status,source,created,updated) VALUES ('j1','built','text','a','b')");
  const r = await B.createBackup(db, bdir, { reason: "daily", now: at(1) });
  const file = path.join(bdir, (r as { file: string }).file), body = JSON.parse(readFileSync(file, "utf8"));
  ok("a backup is one readable file with a checksum, holding the profile and settings and NOT the jobs; it is private to the user (file 0600, folder 0700)", r.ok && mode(file) === 0o600 && mode(bdir) === 0o700 && body.payload.profile && body.payload.settings.length === 3 && !JSON.stringify(body).includes("j1") && body.sha256.length === 64 && /daily/.test(file));
  ok("the backup file is never left half-written: no temporary file remains", readdirSync(bdir).every((f) => !f.endsWith(".tmp")));
  const list = await B.listBackups(bdir);
  ok("listing shows each backup's time, reason and whether it is valid, newest first", list.length === 1 && list[0].valid && list[0].reason === "daily" && list[0].createdAt === at(1).toISOString());
  for (const h of [2, 3, 4, 5]) { touch(db); await B.createBackup(db, bdir, { reason: h === 3 ? "pre-update" : "daily", now: at(h) }); }
  const kept = await B.listBackups(bdir);
  ok("only the newest THREE backups are kept", kept.length === B.KEEP_BACKUPS && kept.map((k) => k.createdAt).join() === [at(5), at(4), at(3)].map((x) => x.toISOString()).join());
  touch(db); const two = await B.createBackup(db, bdir, { reason: "daily", now: at(5) });
  ok("two backups in the same second get different names (none overwritten)", two.ok && "file" in two && new Set(readdirSync(bdir)).size === readdirSync(bdir).length);
  // damage the newest, then check what housekeeping does
  const newest = path.join(bdir, kept[0].file), t = JSON.parse(readFileSync(newest, "utf8")); t.payload.profile.doc = t.payload.profile.doc.replace("Priya", "Mallory"); writeFileSync(newest, JSON.stringify(t));
  const afterTamper = await B.listBackups(bdir);
  ok("a changed or damaged backup is DETECTED by its checksum and listed as invalid with a reason (never trusted)", afterTamper.some((b) => !b.valid && /checksum/.test(b.problem!)));
  touch(db); await B.createBackup(db, bdir, { reason: "daily", now: at(6) });
  const afterPrune = await B.listBackups(bdir);
  ok("after the next good backup, unusable files are removed and the newest three VALID ones remain", afterPrune.length === 3 && afterPrune.every((b) => b.valid) && afterPrune[0].createdAt === at(6).toISOString());
  writeFileSync(path.join(bdir, "backup-x.json"), "not json"); writeFileSync(path.join(bdir, "backup-y.json"), JSON.stringify({ hello: 1 })); writeFileSync(path.join(bdir, "notes.txt"), "mine");
  const mixed = await B.listBackups(bdir);
  ok("junk files are reported invalid (not valid, incomplete), and files that are not backups are ignored and never deleted", mixed.filter((b) => !b.valid).length === 2 && mixed.some((b) => /not valid/.test(b.problem ?? "")) && mixed.some((b) => /incomplete/.test(b.problem ?? "")) && (touch(db), (await B.createBackup(db, bdir, { reason: "daily", now: at(7) })).ok) && existsSync(path.join(bdir, "notes.txt")));
  ok("a backup over the size limit is refused with a plain reason and nothing is written", await (async () => { const big = clone(priya); big.roles[0].bullets[0].text = "x".repeat(B.MAX_BACKUP_BYTES); const bd = openDb(":memory:"); migrate(bd, MIGRATIONS); bd.run("INSERT INTO profile VALUES (1, ?, 1, 't')", JSON.stringify(big)); const dd = fresh(); const res = await B.createBackup(bd, path.join(dd, "B"), { reason: "daily", now: at(0) }); return !res.ok && /unexpectedly large/.test((res as { error: string }).error) && !existsSync(path.join(dd, "B")); })());
  ok("a backup folder that cannot be written gives a plain error, not a crash", await (async () => { const dd = fresh(); writeFileSync(path.join(dd, "B"), "a file, not a folder"); const res = await B.createBackup(db, path.join(dd, "B"), { reason: "daily", now: at(0) }); return !res.ok && /could not write/.test((res as { error: string }).error); })());
  db.close(); empty.close();
}

// ---------- unchanged data, and WHEN to back up ----------
{
  const d = fresh(), bdir = path.join(d, "B"), db = seeded();
  const a = await B.createBackup(db, bdir, { reason: "daily", now: at(0) }), same = await B.createBackup(db, bdir, { reason: "pre-update", now: at(1) });
  ok("a backup of data identical to the newest backup is SKIPPED ('unchanged'): nothing is written, nothing older is pushed out", "file" in a && "skipped" in same && same.skipped === "unchanged" && (await B.listBackups(bdir)).length === 1);
  touch(db);
  ok("as soon as the profile or settings change, the next backup is written", "file" in (await B.createBackup(db, bdir, { reason: "change", now: at(2) })) && (await B.listBackups(bdir)).length === 2);
  // many failed-upgrade launches in a row must not erase the older backups
  const d2 = fresh(), b2 = path.join(d2, "B"), db2 = seeded();
  await B.createBackup(db2, b2, { reason: "daily", now: at(0) }); touch(db2); await B.createBackup(db2, b2, { reason: "daily", now: at(30) }); touch(db2);
  for (let i = 0; i < 6; i++) await B.createBackup(db2, b2, { reason: "pre-migration", now: at(50 + i) });
  const l2 = await B.listBackups(b2);
  ok("six failed-upgrade launches in a row write ONE pre-migration backup (the rest are unchanged data), so the older backups survive", l2.length === 3 && l2.filter((x) => x.reason === "pre-migration").length === 1 && l2.some((x) => x.createdAt === at(0).toISOString()));
  db.close(); db2.close();
  const R = (h: number, reason: string, valid = true) => ({ createdAt: at(h).toISOString(), reason: reason as never, valid });
  const dec = (nowH: number, list: ReturnType<typeof R>[]) => B.backupDecision(at(nowH), list);
  ok("decision: no backup at all means a daily backup is due", JSON.stringify(dec(0, [])) === '{"due":true,"reason":"daily"}' && JSON.stringify(dec(0, [R(0, "daily", false)])) === '{"due":true,"reason":"daily"}');
  ok("decision: a regular backup under an hour old means nothing is due; between an hour and a day old means a 'change' backup is due; a day or more means daily", !dec(0.5, [R(0, "daily")]).due && JSON.stringify(dec(2, [R(0, "daily")])) === '{"due":true,"reason":"change"}' && JSON.stringify(dec(24, [R(0, "daily")])) === '{"due":true,"reason":"daily"}' && JSON.stringify(dec(23.9, [R(0, "daily")])) === '{"due":true,"reason":"change"}');
  ok("decision: change backups do not count as the day's backup (daily still becomes due 24 hours after the last regular one, even if a change backup is recent); an upgrade-only backup does not count either", JSON.stringify(dec(25, [R(24, "change"), R(0, "daily")])) === '{"due":true,"reason":"daily"}' && !dec(24.5, [R(24, "change"), R(1, "daily")]).due && JSON.stringify(dec(2, [R(1, "pre-migration")])) === '{"due":true,"reason":"daily"}');
  ok("decision: the newest valid backup decides, an invalid newer file is ignored", JSON.stringify(dec(2, [R(1.9, "daily", false), R(0, "daily")])) === '{"due":true,"reason":"change"}');
  // the scheduled run end to end, with real files
  const d3 = fresh(), b3 = path.join(d3, "B"), db3 = seeded();
  const s1 = await B.scheduledBackup(db3, b3, at(0)), s2 = await B.scheduledBackup(db3, b3, at(0.5)), s3 = await B.scheduledBackup(db3, b3, at(2));
  touch(db3);
  const s4 = await B.scheduledBackup(db3, b3, at(3)), s5 = await B.scheduledBackup(db3, b3, at(3.2)); touch(db3); const s6 = await B.scheduledBackup(db3, b3, at(26));
  const kinds = (await B.listBackups(b3)).map((x) => x.reason).join();
  ok("scheduled run: first launch writes a daily backup; within the hour nothing; an hour later with no edits it writes nothing; after an edit it writes a 'change' backup; after a day (with edits again), a daily one; had nothing changed, even the daily one is skipped as unchanged", "file" in s1 && "skipped" in s2 && s2.skipped === "not due" && "skipped" in s3 && s3.skipped === "unchanged" && "file" in s4 && "skipped" in s5 && "file" in s6 && kinds === "daily,change,daily".split(",").reverse().join());
  db3.close();
  // retention: three regular plus one recent change backup
  const d4 = fresh(), b4 = path.join(d4, "B"), db4 = seeded();
  for (const [h, r] of [[0, "daily"], [30, "daily"], [60, "daily"], [90, "daily"], [91.5, "change"], [93, "change"]] as [number, BackupReasonT][]) { touch(db4); await B.createBackup(db4, b4, { reason: r, now: at(h) }); }
  const l4 = await B.listBackups(b4);
  ok("retention: the newest THREE regular backups and the newest ONE change backup are kept (the older change backup is dropped, the daily ones are not pushed out by it)", l4.length === 4 && l4.filter((x) => x.reason === "change").length === 1 && l4.filter((x) => x.reason === "daily").length === 3 && l4.find((x) => x.reason === "change")!.createdAt === at(93).toISOString() && !l4.some((x) => x.createdAt === at(0).toISOString()));
  db4.close();
}

// ---------- restore ----------
{
  const d = fresh(), bdir = path.join(d, "B"), db = seeded(); db.run("INSERT INTO jobs(folder,status,source,created,updated) VALUES ('keepme','built','text','a','b')");
  const made = await B.createBackup(db, bdir, { reason: "daily", now: at(1) }) as { file: string };
  const before = JSON.stringify((loadProfile(db) as { profile: Prof }).profile), settingsBefore = JSON.stringify(getSettings(db).settings);
  const p2 = clone(priya); p2.identity.city = "Elsewhere"; saveProfile(db, p2, at(2)); setSettings(db, { tone: "neutral", "telegram.chatId": 7 }, at(2));
  const r = await B.restoreBackup(db, bdir, made.file);
  ok("restore puts the profile and settings back exactly as they were, and leaves the jobs alone", r.ok && JSON.stringify((loadProfile(db) as { profile: Prof }).profile) === before && JSON.stringify(getSettings(db).settings) === settingsBefore && db.all("SELECT * FROM jobs WHERE folder='keepme'").length === 1);
  const snapshot = () => JSON.stringify([db.all("SELECT * FROM profile"), db.all("SELECT * FROM settings")]);
  const base = snapshot(), good = JSON.parse(readFileSync(path.join(bdir, made.file), "utf8"));
  const write = (name: string, mut: (b: any) => void, resum = true) => { const b = clone(good); mut(b); if (resum) b.sha256 = require_sha(b.payload); writeFileSync(path.join(bdir, name), JSON.stringify(b)); return name; };
  const { createHash } = await import("node:crypto"); const require_sha = (p: unknown) => createHash("sha256").update(JSON.stringify(p)).digest("hex");
  const cases: [string, string][] = [
    [write("backup-t1.json", (b) => { b.payload.profile.doc = "{nope"; }), "cannot be read"],
    [write("backup-t2.json", (b) => { b.payload.profile.doc = JSON.stringify({ x: 1 }); }), "not valid"],
    [write("backup-t3.json", (b) => { b.payload.profile.profile_format = 99; }), "newer version"],
    [write("backup-t4.json", (b) => { b.backupFormat = 99; }), "newer version"],
    [write("backup-t5.json", (b) => { b.payload.profile.doc += " "; }, false), "checksum"],
    ["../outside.json", "not a backup file"],
    ["backup-missing.json", "cannot be read"],
  ];
  const results = await Promise.all(cases.map(async ([f]) => B.restoreBackup(db, bdir, f)));
  ok("a restore is checked before anything changes: unreadable, invalid or newer-format profiles, a newer backup format, a changed file, a path outside the folder and a missing file are all refused with a reason, and the database is untouched", results.every((x, i) => !x.ok && new RegExp(cases[i][1]).test((x as { error: string }).error)) && snapshot() === base);
  const nothing = await B.restoreBackup(db, bdir, write("backup-t6.json", (b) => { b.payload.profile = null; b.payload.settings = [{ key: "tone", value: '"neutral"', updated_at: "t" }, { key: "madeUpKey", value: "1", updated_at: "t" }, { key: "tone", value: 5, updated_at: "t" }]; }));
  ok("restoring a backup with no profile restores that state; settings keys that this version does not know, or malformed rows, are not restored", nothing.ok && loadProfile(db).status === "none" && db.all("SELECT * FROM settings").length === 1 && getSettings(db).settings.tone === "neutral");
  db.close();
}

// ---------- opening the data folder ----------
{
  const d = fresh();
  const o1 = await openStore(d, { now: at(0) });
  ok("a brand-new data folder opens, is created at the latest format, makes no backup, and the folder is private (0700)", o1.status === "ok" && o1.created && o1.migrated.length === MIGRATIONS.length && o1.profile === "none" && o1.backups.length === 0 && mode(d) === 0o700 && o1.db.version() === MIGRATIONS.length);
  if (o1.status === "ok") { saveProfile(o1.db, priya, at(0)); setSettings(o1.db, { tone: "concise" }, at(0)); o1.db.close(); }
  const o2 = await openStore(d, { now: at(1) });
  ok("reopening keeps everything, runs no upgrade and makes no backup", o2.status === "ok" && !o2.created && o2.migrated.length === 0 && o2.profile === "ok" && o2.backups.length === 0);
  if (o2.status === "ok") o2.db.close();
}
{
  // a database from an OLDER version holding data: the upgrade is preceded by a backup
  const d = fresh(), f = path.join(d, DB_FILE), old = openDb(f); migrate(old, MIGRATIONS.slice(0, 1)); old.run("INSERT INTO profile(id, doc, profile_format, updated_at) VALUES (1, ?, 1, ?)", JSON.stringify(JSON.parse(readFileSync(path.join(dir, "fixtures", "v0.0.1", "profile-v1.json"), "utf8"))), at(0).toISOString()); /* a profile as the OLD app stored it (the new save path needs the list table, which only the migration makes) */ setSettings(old, { tone: "concise" }, at(0)); old.close();
  const o = await openStore(d, { now: at(3) });
  const bk = o.status === "ok" ? o.backups : [];
  ok("an older database is upgraded after a 'pre-migration' backup of its profile and settings was written; nothing is lost", o.status === "ok" && o.migrated.length === MIGRATIONS.length - 1 && bk.length === 1 && bk[0].reason === "pre-migration" && o.profile === "ok" && getSettings(o.db).settings.tone === "concise");
  if (o.status === "ok") o.db.close();
  // failing upgrade: v3 throws
  const d2 = fresh(), db2 = openDb(path.join(d2, DB_FILE)); migrate(db2, MIGRATIONS); saveProfile(db2, priya, at(0)); db2.close();
  const bad = [...MIGRATIONS, { version: MIGRATIONS.length + 1, name: "breaks", up: (x: any) => { x.exec("CREATE TABLE half(a)"); throw new Error("kaboom"); } }];
  const f2 = await openStore(d2, { now: at(4), migrations: bad });
  const chk = openDb(path.join(d2, DB_FILE));
  ok("a failing upgrade is reported plainly, a backup was taken first, and the data is exactly as before (old version, no half-made table, profile intact)", f2.status === "upgrade-failed" && /kaboom/.test(f2.message) && f2.backups.length === 1 && chk.version() === MIGRATIONS.length && loadProfile(chk).status === "ok" && !chk.all("SELECT name FROM sqlite_master").some((r: any) => r.name === "half"));
  chk.close();
  // backup folder unwritable, upgrade pending
  const d3 = fresh(), old3 = openDb(path.join(d3, DB_FILE)); migrate(old3, MIGRATIONS.slice(0, 1)); old3.run("INSERT INTO profile(id, doc, profile_format, updated_at) VALUES (1, ?, 1, ?)", readFileSync(path.join(dir, "fixtures", "v0.0.1", "profile-v1.json"), "utf8"), at(0).toISOString()); old3.close(); writeFileSync(path.join(d3, BACKUPS_DIR), "blocking file");
  const f3 = await openStore(d3, { now: at(5) });
  const c3 = openDb(path.join(d3, DB_FILE));
  ok("if no backup can be made, the upgrade is REFUSED and the data is not changed", f3.status === "upgrade-failed" && /no backup could be made first/.test(f3.message) && c3.version() === 1);
  c3.close();
  // too new
  const d4 = fresh(), db4 = openDb(path.join(d4, DB_FILE)); migrate(db4, MIGRATIONS); db4.setVersion(99); db4.close(); const bytes4 = readFileSync(path.join(d4, DB_FILE));
  const f4 = await openStore(d4, { now: at(6) });
  ok("data from a newer format is reported (update the app) and the file is not touched", f4.status === "too-new" && /update the app/.test(f4.message) && readFileSync(path.join(d4, DB_FILE)).equals(bytes4));
  // damaged profile inside a sound database
  const d5 = fresh(), db5 = openDb(path.join(d5, DB_FILE)); migrate(db5, MIGRATIONS); db5.run("INSERT INTO profile VALUES (1, '{broken', 1, 't')"); db5.close();
  const f5 = await openStore(d5, { now: at(7) });
  ok("a sound database holding a damaged profile opens and says so (profile: damaged), so the app can offer the backup", f5.status === "ok" && f5.profile === "damaged");
  if (f5.status === "ok") f5.db.close();
}

// ---------- damage and recovery ----------
{
  const d = fresh(), f = path.join(d, DB_FILE), bdir = path.join(d, BACKUPS_DIR);
  const s = await openStore(d, { now: at(0) }); if (s.status !== "ok") throw new Error("setup");
  saveProfile(s.db, priya, at(0)); setSettings(s.db, { tone: "concise", accent: "forest" }, at(0));
  await B.createBackup(s.db, bdir, { reason: "daily", now: at(1) }); s.db.close();
  const bytes = readFileSync(f); for (let i = 100; i < Math.min(bytes.length, 1500); i++) bytes[i] = 0xff; writeFileSync(f, bytes);
  for (const x of [f + "-wal", f + "-shm"]) rmSync(x, { force: true });
  const bad = await openStore(d, { now: at(2) });
  ok("a damaged database is detected at launch: it is reported with a reason and the available backups, and the file is NOT touched", bad.status === "damaged" && bad.backups.length === 1 && bad.backups[0].valid && readFileSync(f).equals(bytes));
  const junkRes = await (async () => { const dj = fresh(); writeFileSync(path.join(dj, DB_FILE), "plain text, not a database. ".repeat(100)); return openStore(dj, { now: at(2) }); })();
  ok("a file that is not a database at all is reported as damaged too", junkRes.status === "damaged");
  const badRecover = await recoverFromBackup(d, "backup-nope.json", { now: at(3) });
  ok("recovering from a bad backup is refused and changes nothing (the damaged file stays where it is)", !badRecover.ok && readFileSync(f).equals(bytes));
  const rec = await recoverFromBackup(d, bad.status === "damaged" ? bad.backups[0].file : "", { now: at(3) });
  ok("recovery moves the damaged file aside with a date (never deletes it), builds a fresh database at the latest format and restores the profile and settings", rec.ok && existsSync(path.join(d, (rec as { movedAside: string }).movedAside)) && readFileSync(path.join(d, (rec as { movedAside: string }).movedAside)).equals(bytes) && (rec as { db: ReturnType<typeof openDb> }).db.version() === MIGRATIONS.length && canon((loadProfile((rec as { db: ReturnType<typeof openDb> }).db) as { profile: Prof }).profile) === canon(priya) && getSettings((rec as { db: ReturnType<typeof openDb> }).db).settings.accent === "forest");
  if (rec.ok) rec.db.close();
  const again = await openStore(d, { now: at(4) });
  ok("after recovery the folder opens normally", again.status === "ok" && again.profile === "ok");
  if (again.status === "ok") again.db.close();
}
{ // a real v0.0.1 backup file (made by the old code) restores into the new app
  const d = mkdtempSync(path.join(os.tmpdir(), "cvapp-bk-old-")); roots.push(d);
  const file = "backup-v0.0.1.json", { copyFileSync } = await import("node:fs"); copyFileSync(path.join(dir, "fixtures", "v0.0.1", file), path.join(d, file));
  const listed = (await B.listBackups(d)).find((b) => b.file === file);
  const db = openDb(":memory:"); migrate(db, MIGRATIONS); const res = await B.restoreBackup(db, d, file);
  const row = db.get<{ doc: string; profile_format: number }>("SELECT doc, profile_format FROM profile WHERE id = 1")!, lp = loadProfile(db), st = getSettings(db);
  ok("v0.0.1 backup (real file): it is listed as valid and restores", listed?.valid === true && res.ok && res.profile);
  ok("v0.0.1 backup (real file): the profile is put back as format 3 (upgraded, countries from the clear sentence, avoided level and roles removed, notes kept) with every role and bullet", row.profile_format === 3 && JSON.parse(row.doc).schemaVersion === 3 && lp.status === "ok" && JSON.stringify(lp.profile.rules.workAuthorisedCountries) === '["GB"]' && JSON.stringify(lp.profile.rules.seniority.levels) === '["mid","staff"]' && lp.profile.roles.length === 4 && lp.profile.roles.reduce((n, r) => n + r.bullets.length, 0) === 9 && (JSON.parse(row.doc).migrationNotes ?? []).length === 3);
  ok("v0.0.1 backup (real file): its settings come back; the removed showRightToWork is dropped without an error or a repair", st.settings.tone === "neutral" && !("showRightToWork" in st.settings) && st.repaired.length === 0 && db.all("SELECT * FROM settings WHERE key = 'showRightToWork'").length === 0);
  // the removed setting straight from a database written by v0.0.1: ignored at start-up, not an error, and a later change of other settings still works
  const old = openDb(":memory:"); migrate(old, MIGRATIONS); old.run("INSERT INTO settings(key, value, updated_at) VALUES ('showRightToWork', 'false', 't')");
  const g = getSettings(old), w = setSettings(old, { tone: "concise" }, at(0));
  ok("removed setting: a stored showRightToWork is ignored when settings are read (no error, nothing repaired) and is not offered back", !("showRightToWork" in g.settings) && g.repaired.length === 0 && w.ok && getSettings(old).settings.tone === "concise");
  { const od = openDb(":memory:"); migrate(od, MIGRATIONS.slice(0, 5)); od.run("INSERT INTO settings(key, value, updated_at) VALUES ('showRightToWork', 'false', 't'), ('tone', '\"neutral\"', 't'), ('someOtherKey', '1', 't')"); migrate(od, MIGRATIONS);
    ok("removed setting: the stored showRightToWork row is physically deleted by the upgrade (absent from the table); other rows are untouched", od.all("SELECT * FROM settings WHERE key = 'showRightToWork'").length === 0 && od.all("SELECT key FROM settings").map((r) => r.key).sort().join() === "someOtherKey,tone"); }
  ok("removed setting: trying to set it is refused like any unknown setting", (() => { const r = setSettings(old, { showRightToWork: true } as never, at(0)); return !r.ok; })());
}
{ // the identity history travels in a backup: a restore keeps the masking protection, even into a fresh database; an older backup without it still restores
  const IH = await import("../src/store/identity-history.ts"), d = mkdtempSync(path.join(os.tmpdir(), "cvapp-bk-ih-")); roots.push(d);
  const src = openDb(":memory:"); migrate(src, MIGRATIONS); const old = clone(priya); old.identity.email = "former.address@example.org"; saveProfile(src, old, at(0)); const cur = clone(priya); cur.identity.email = "current.address@example.org"; saveProfile(src, cur, at(1));
  const made = await B.createBackup(src, d, { reason: "daily", now: at(2) }); if (!made.ok || !("file" in made)) throw new Error("backup failed");
  const dst = openDb(":memory:"); migrate(dst, MIGRATIONS); const res = await B.restoreBackup(dst, d, made.file);
  ok("identity history: a backup carries every value ever saved, and a restore into a fresh database brings back the OLD address too", res.ok && IH.loadHistory(dst).some((f) => f.email === "former.address@example.org") && IH.loadHistory(dst).some((f) => f.email === "current.address@example.org"));
}
{ // atomic: the privacy list goes in the SAME transaction as the profile and settings; a failed history write rolls everything back and is reported
  const IH = await import("../src/store/identity-history.ts"), d = mkdtempSync(path.join(os.tmpdir(), "cvapp-bk-atomic-")); roots.push(d); const { copyFileSync } = await import("node:fs");
  const base = () => { const x = openDb(":memory:"); migrate(x, MIGRATIONS); saveProfile(x, priya, at(0)); setSettings(x, { tone: "concise" }, at(0)); return x; };
  const state = (x: ReturnType<typeof openDb>) => JSON.stringify([x.all("SELECT doc, profile_format, updated_at FROM profile"), x.all("SELECT key, value FROM settings ORDER BY key"), IH.loadHistory(x)]);
  const failing = (x: ReturnType<typeof openDb>) => { const run = x.run.bind(x); (x as { run: unknown }).run = (sql: string, ...p: never[]) => { if (/INSERT OR IGNORE INTO identity_history/.test(sql)) throw new Error("disk full"); return (run as (s: string, ...a: unknown[]) => unknown)(sql, ...p); }; };
  copyFileSync(path.join(dir, "fixtures", "v0.0.1", "backup-v0.0.1.json"), path.join(d, "backup-v0.0.1.json"));
  const a1 = base(), before = state(a1); failing(a1); const r1 = await B.restoreBackup(a1, d, "backup-v0.0.1.json");
  ok("atomic restore (a): a forced privacy-list write failure on an OLD (v0.0.1) backup rolls back: the profile, the settings and the list are exactly as before, and an error is reported", !r1.ok && /nothing was changed/.test((r1 as { error: string }).error) && state(a1) === before);
  const src = base(), made = await B.createBackup(src, d, { reason: "daily", now: at(5) }); if (!made.ok || !("file" in made)) throw new Error("backup failed");
  const a2 = base(), before2 = state(a2); failing(a2); const r2 = await B.restoreBackup(a2, d, made.file);
  ok("atomic restore (a2): the same for a NEW backup (with a privacy list)", !r2.ok && state(a2) === before2);
  const bad = JSON.parse(readFileSync(path.join(d, made.file), "utf8")); bad.payload.identity = [{ kind: "email", value: "x".repeat(100_001), first_seen: "t" }]; bad.sha256 = (await import("node:crypto")).createHash("sha256").update(JSON.stringify(bad.payload)).digest("hex"); writeFileSync(path.join(d, "backup-bad.json"), JSON.stringify(bad));
  const a3 = base(), before3 = state(a3), r3 = await B.restoreBackup(a3, d, "backup-bad.json");
  ok("atomic restore (b): a privacy list with an oversized value is refused BEFORE anything changes", !r3.ok && /privacy list/.test((r3 as { error: string }).error) && state(a3) === before3);
}
{ // size: equivalent values are one row; 500 values + a duplicate + a case variant -> 500 rows; nothing is evicted
  const IH = await import("../src/store/identity-history.ts"), x = openDb(":memory:"); migrate(x, MIGRATIONS);
  for (let i = 0; i < 500; i++) IH.recordFacts(x, { email: `user${i}@example.org` }, at(0));
  IH.recordFacts(x, { email: "user7@example.org" }, at(1)); IH.recordFacts(x, { email: "USER7@Example.ORG " }, at(2));
  IH.recordFacts(x, { phone: "+44 7700 900123" }, at(3)); IH.recordFacts(x, { phone: "07700-900-123" }, at(3)); IH.recordFacts(x, { name: "Will  Young" }, at(3)); IH.recordFacts(x, { name: "WILL young" }, at(3)); IH.recordFacts(x, { github: "https://www.GitHub.com/Alex/" }, at(3)); IH.recordFacts(x, { github: "github.com/alex" }, at(3));
  const n = (k: string) => (x.get<{ n: number }>("SELECT COUNT(*) AS n FROM identity_history WHERE kind = ?", k) as { n: number }).n;
  ok("size: 500 emails + an exact duplicate + a case variant -> 500 rows; names, links and phones in equivalent forms are one row each (phones differ by the country code, so two); no value is dropped", n("email") === 500 && n("name") === 1 && n("github") === 1 && n("phone") === 2 && IH.loadHistory(x).length === 504);
}
{ // a backup must FAIL (and write nothing) when the database should have a privacy list but it cannot be read; an oversized value is REJECTED, never silently cut
  const d = mkdtempSync(path.join(os.tmpdir(), "cvapp-bk-fail-")); roots.push(d);
  const x = openDb(":memory:"); migrate(x, MIGRATIONS); saveProfile(x, priya, at(0)); const all = x.all.bind(x); (x as { all: unknown }).all = (sql: string, ...p: never[]) => { if (/identity_history/.test(sql)) throw new Error("database is locked"); return (all as (s: string, ...a: unknown[]) => unknown)(sql, ...p); };
  const res = await B.createBackup(x, path.join(d, "B"), { reason: "daily", now: at(1) });
  ok("backup: with the privacy list unreadable the backup FAILS with a plain error and no file is written", !res.ok && /privacy list/.test((res as { error: string }).error) && !existsSync(path.join(d, "B")));
  const y = openDb(":memory:"); migrate(y, MIGRATIONS); saveProfile(y, priya, at(0)); const made = await B.createBackup(y, d, { reason: "daily", now: at(1) }); if (!made.ok || !("file" in made)) throw new Error("backup failed");
  const big = JSON.parse(readFileSync(path.join(d, made.file), "utf8")); big.payload.identity = [{ kind: "website", value: "https://example.org/" + "a".repeat(100_001), first_seen: "t" }]; big.sha256 = (await import("node:crypto")).createHash("sha256").update(JSON.stringify(big.payload)).digest("hex"); writeFileSync(path.join(d, "backup-big.json"), JSON.stringify(big));
  const z = openDb(":memory:"); migrate(z, MIGRATIONS); saveProfile(z, priya, at(0)); const before = JSON.stringify(z.all("SELECT doc FROM profile")), r2 = await B.restoreBackup(z, d, "backup-big.json");
  ok("restore: a privacy-list value over the cap (100,000 characters after normalising) fails the WHOLE restore with a clear error, before any change", !r2.ok && /100000 characters/.test((r2 as { error: string }).error) && JSON.stringify(z.all("SELECT doc FROM profile")) === before);
}
{ // round 8: an archive whose PROFILE holds an over-limit website is never silently filtered: it is accepted and the value is protected (up to the cap), or refused beyond the cap
  const IH = await import("../src/store/identity-history.ts"), V = await import("../src/profile-v2.ts"), d = mkdtempSync(path.join(os.tmpdir(), "cvapp-bk-big-")); roots.push(d); const { maskOwnFacts } = await import("../src/persona.ts");
  const mk = async (len: number) => { const P = clone(priya); P.identity.website = "https://big.example.org/" + "a".repeat(len); const x = openDb(":memory:"); migrate(x, MIGRATIONS); x.run("INSERT INTO profile(id, doc, profile_format, updated_at) VALUES (1, ?, 3, ?)", JSON.stringify(V.migrateV1ToV2(P, at(0).toISOString())), at(0).toISOString()); IH.recordFacts(x, { email: "other@example.org" }, at(0)); const m = await B.createBackup(x, d, { reason: "daily", now: at(len % 997 + 1) }); if (!m.ok || !("file" in m)) throw new Error("backup failed"); return m.file; };
  const f1 = await mk(2100), f2 = await mk(100_500), dst = () => { const y = openDb(":memory:"); migrate(y, MIGRATIONS); saveProfile(y, priya, at(0)); return y; };
  const y1 = dst(), r1 = await B.restoreBackup(y1, d, f1);
  ok("restore: a backup whose profile holds a 2,100-character website (an older build allowed it) restores AND the value is protected in the privacy list (never silently left out)", r1.ok && maskOwnFacts("x https://big.example.org/" + "a".repeat(2100) + " y", IH.loadHistory(y1)) === "x [link] y");
  const y2 = dst(), before = JSON.stringify(y2.all("SELECT doc FROM profile")), r2 = await B.restoreBackup(y2, d, f2);
  ok("restore: a profile hard fact beyond the cap (100,000 characters) refuses the WHOLE restore with the 'too long' message, before any change", !r2.ok && /too long to save/.test((r2 as { error: string }).error) && JSON.stringify(y2.all("SELECT doc FROM profile")) === before);
}
for (const r of roots) rmSync(r, { recursive: true, force: true });
console.log(failures === 0 ? "\nall backup tests passed" : `\n${failures} backup test(s) FAILED`);
process.exit(failures === 0 ? 0 : 1);
