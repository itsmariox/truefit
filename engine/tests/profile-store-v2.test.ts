// Schema v2, step A: the database side. A v1 document (like the one on a real Mac today) is READ as v2 without being written; the first save writes v2; saves from the v1-shaped page keep
// provenance; backups of both formats restore; a newer format is still refused.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
const dir = path.dirname(fileURLToPath(import.meta.url));
const { openDb } = await import("../src/store/db.ts");
const { migrate } = await import("../src/store/migrate.ts");
const { MIGRATIONS } = await import("../src/store/schema.ts");
const S = await import("../src/store/profile-store.ts");
const B = await import("../src/store/backup.ts");
const V = await import("../src/profile-v2.ts");
type Prof = import("../src/profile.ts").Profile;
let failures = 0; const ok = (n: string, c: boolean) => { if (!c) failures++; console.log((c ? "PASS " : "FAIL ") + n); };
const canon = (x: unknown): string => JSON.stringify(x, (_k, v) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, v[k]])) : v));
const priya: Prof = JSON.parse(readFileSync(path.join(dir, "fixtures", "profile-priya.json"), "utf8"));
const old1: Prof = JSON.parse(readFileSync(path.join(dir, "fixtures", "v0.0.1", "profile-v1.json"), "utf8")); // a profile exactly as v0.0.1 stored it (format 1)
const T0 = new Date("2026-03-01T10:00:00Z"), T1 = new Date("2026-03-02T10:00:00Z"), tmp = mkdtempSync(path.join(os.tmpdir(), "cvapp-pv2-"));
const fresh = () => { const db = openDb(":memory:"); migrate(db, MIGRATIONS); return db; };
const row = (db: ReturnType<typeof openDb>) => db.get<{ doc: string; profile_format: number; updated_at: string }>("SELECT doc, profile_format, updated_at FROM profile WHERE id = 1")!;

{ // a v0.0.1 (format 1) document: read as the new shape in memory, written as format 3 only by the first save
  const db = fresh(); db.run("INSERT INTO profile(id, doc, profile_format, updated_at) VALUES (1, ?, 1, ?)", JSON.stringify(old1), T0.toISOString());
  const before = row(db), l1 = S.loadProfile(db), l2 = S.loadProfileV2(db), after = row(db);
  ok("v1 data: reading it gives the new shape (countries from a clear right-to-work sentence, avoided level removed, no avoided roles) with the same roles and bullets", l1.status === "ok" && l1.profile.schemaVersion === 3 && JSON.stringify(l1.profile.rules.workAuthorisedCountries) === '["GB"]' && JSON.stringify(l1.profile.rules.seniority.levels) === '["mid","staff"]' && l1.profile.roles.length === old1.roles.length && l1.profile.roles[0].bullets[0].text === old1.roles[0].bullets[0].text);
  ok("v1 data: reading it as v2 converts in memory (storedFormat 1, legacy provenance) and WRITES NOTHING (document, format and time unchanged)", l2.status === "ok" && l2.storedFormat === 1 && l2.profile.facts.roles[0].bullets[0].meta.origin === "legacy" && before.doc === after.doc && after.profile_format === 1 && before.updated_at === after.updated_at);
  const view = (l1 as { profile: Prof }).profile, save = S.saveProfile(db, view, T1); const r = row(db);
  ok("v1 data: the first save (from the page) writes format 3 and the view of it is unchanged; the migration notes are kept", save.ok && r.profile_format === 3 && JSON.parse(r.doc).schemaVersion === 3 && canon((S.loadProfile(db) as { profile: Prof }).profile) === canon(view) && (JSON.parse(r.doc).migrationNotes ?? []).length >= 2);
}
{ // provenance survives a save from the v1-shaped page
  const db = fresh(), p2 = V.migrateV1ToV2(priya, T0.toISOString());
  p2.sources = [{ id: "s1", kind: "cv", label: "CV", addedAt: T0.toISOString(), textHash: "h", text: "masked" }]; p2.facts.roles[0].bullets[0].meta = { origin: "cv", trust: "trusted", addedAt: T0.toISOString(), sourceId: "s1", quote: "q" };
  p2.facts.languages = [{ id: "l1", name: "English", level: "native", meta: { origin: "cv", trust: "trusted", addedAt: T0.toISOString(), sourceId: "s1" } }]; p2.migrationNotes = [{ id: "n1", at: T0.toISOString(), text: "note", kept: {} }]; p2.locked.contact.github = "github.com/sam";
  ok("provenance: the v2 profile saves", S.saveProfileV2(db, p2, T0).ok);
  const view = (S.loadProfile(db) as { profile: Prof }).profile; view.identity.city = "Leeds";
  ok("provenance: a v1-shaped save (an edit of the city) keeps the source, the quote, the language and the visa note", S.saveProfile(db, view, T1).ok && (() => { const q = S.loadProfileV2(db) as { profile: import("../src/profile-v2.ts").Profile2 }; return q.profile.locked.identity.city === "Leeds" && q.profile.facts.roles[0].bullets[0].meta.sourceId === "s1" && q.profile.facts.roles[0].bullets[0].meta.quote === "q" && q.profile.facts.languages.length === 1 && q.profile.migrationNotes?.[0]?.id === "n1" && q.profile.locked.contact.github === "github.com/sam" && q.profile.sources[0].text === "masked"; })());
}
{ // backups of both formats restore
  const dbOld = fresh(); dbOld.run("INSERT INTO profile(id, doc, profile_format, updated_at) VALUES (1, ?, 1, ?)", JSON.stringify(old1), T0.toISOString());
  const dOld = path.join(tmp, "old"), bo = await B.createBackup(dbOld, dOld, { reason: "change", now: T0 }), lo = await B.listBackups(dOld);
  const dbNew = fresh(); S.saveProfileV2(dbNew, V.migrateV1ToV2(priya, T0.toISOString()), T0); const dNew = path.join(tmp, "new"), bn = await B.createBackup(dbNew, dNew, { reason: "change", now: T1 }), ln = await B.listBackups(dNew);
  ok("backup: a backup of a v1 profile and a backup of a v2 profile are both written and valid", bo.ok && bn.ok && lo[0]?.valid === true && ln[0]?.valid === true);
  const t1 = fresh(), r1 = await B.restoreBackup(t1, dOld, lo[0].file), t2 = fresh(), r2 = await B.restoreBackup(t2, dNew, ln[0].file);
  ok("backup: restoring a v0.0.1 (format 1) backup puts back an upgraded format-3 document; restoring a current backup gives the same profile back", r1.ok && r2.ok && row(t1).profile_format === 3 && row(t2).profile_format === 3 && JSON.parse(row(t1).doc).schemaVersion === 3 && JSON.stringify((S.loadProfile(t1) as { profile: Prof }).profile.rules.workAuthorisedCountries) === '["GB"]' && canon((S.loadProfile(t2) as { profile: Prof }).profile) === canon(priya));
}
{ // a newer format is refused, damaged v2 is reported
  const db = fresh(); db.run("INSERT INTO profile(id, doc, profile_format, updated_at) VALUES (1, ?, 4, ?)", JSON.stringify(priya), T0.toISOString());
  const l = S.loadProfileV2(db), s = S.saveProfile(db, priya, T1);
  ok("newer format: format 4 is reported too-new (found 4, known 3) and is never overwritten", l.status === "too-new" && l.found === 4 && l.known === 3 && !s.ok && row(db).profile_format === 4);
  const d2 = fresh(); const broken = V.migrateV1ToV2(priya, T0.toISOString()); delete (broken.facts.roles[0] as any).meta; d2.run("INSERT INTO profile(id, doc, profile_format, updated_at) VALUES (1, ?, 3, ?)", JSON.stringify(broken), T0.toISOString());
  ok("damaged v2: a v2 document with missing provenance is reported damaged, not loaded and not handed to any reader", S.loadProfileV2(d2).status === "damaged" && S.loadProfile(d2).status === "damaged");
}

// ---------- v0.0.1 -> v0.0.2 with the fixtures made by the OLD code (tests/fixtures/v0.0.1) ----------
{
  const { openStore } = await import("../src/store/open.ts"), { upgradeProfileDoc, upgradeView, upgradeRules } = await import("../src/profile-upgrade.ts"), { profileToPersona } = await import("../src/profile.ts"), { validateProfile2 } = await import("../src/profile-v2.ts");
  const fx = JSON.parse(readFileSync(path.join(dir, "fixtures", "v0.0.1", "store-v2-row.json"), "utf8")) as { doc: any; profile_format: number; updated_at: string };
  const AT = fx.updated_at, seed = (db: ReturnType<typeof fresh>) => db.run("INSERT INTO profile(id, doc, profile_format, updated_at) VALUES (1, ?, ?, ?)", JSON.stringify(fx.doc), fx.profile_format, fx.updated_at);
  ok("fixture: it is a real v0.0.1 store row (format 2, work in `locked`, avoided roles in the preferences)", fx.profile_format === 2 && fx.doc.schemaVersion === 2 && !!fx.doc.locked.work.rightToWork && fx.doc.preferences.avoidRoles.length === 2);
  // 1. the persisted v2 store through the database migration (what opening the app does), backup first
  const dataDir = path.join(tmp, "data-v2"), { mkdirSync, writeFileSync } = await import("node:fs");
  mkdirSync(dataDir, { recursive: true });
  { const old = openDb(path.join(dataDir, "app.db")); migrate(old, MIGRATIONS.slice(0, 5)); seed(old); old.close(); }
  const o1 = await openStore(dataDir, { now: T1 });
  if (o1.status !== "ok") throw new Error("open failed: " + o1.status);
  const rowA = row(o1.db), docA = JSON.parse(rowA.doc), bks = o1.backups.filter((b) => b.reason === "pre-migration");
  ok("upgrade: opening a v0.0.1 database runs the new migration, takes the pre-migration backup of the OLD document first, and the profile loads", o1.migrated.includes("profile for v0.0.2") && bks.length === 1 && bks[0].valid && o1.profile === "ok" && rowA.profile_format === 3 && docA.schemaVersion === 3 && rowA.updated_at === AT);
  ok("upgrade: salary floor keeps its amount and GBP; levels lose the avoided ones; avoided roles are gone; the clear sentence became GB; sponsorship everywhere is off", JSON.stringify(docA.preferences.salaryFloor) === '{"amount":45000,"currency":"GBP"}' && JSON.stringify(docA.preferences.seniority) === '{"levels":["mid","staff"]}' && !("avoidRoles" in docA.preferences) && JSON.stringify(docA.preferences.workAuthorisedCountries) === '["GB"]' && docA.preferences.sponsorshipEverywhere === false && !("work" in docA.locked) && docA.preferences.availability === "one month notice");
  const p2 = o1.db.get<{ doc: string }>("SELECT doc FROM profile WHERE id = 1")!.doc, P2 = JSON.parse(p2) as import("../src/profile-v2.ts").Profile2;
  const m = (id: string, b: string) => P2.facts.roles.find((r) => r.id === id)!.bullets.find((x) => x.id === b)!.meta;
  ok("upgrade: provenance is kept exactly (a cv bullet keeps its source and quote; a said, review bullet stays in review; legacy stays legacy), with the links, sources, unchecked fields, dismissals and log", JSON.stringify(m("r1", "b1")) === JSON.stringify(fx.doc.facts.roles[0].bullets[0].meta) && m("r1", "b1").origin === "cv" && m("r1", "b1").sourceId === "s1" && m("r4", "b9").trust === "review" && m("r4", "b9").confirmedIn === "conversation" && m("r1", "b2").origin === "legacy" && JSON.stringify(P2.locked.contact.links) === '["https://example.com/jordan"]' && JSON.stringify(P2.review) === JSON.stringify(fx.doc.review) && P2.sources.length === 1 && P2.log.length === 1 && JSON.stringify(P2.facts.skills) === JSON.stringify(fx.doc.facts.skills) && JSON.stringify(P2.guards) === JSON.stringify(fx.doc.guards) && !("lenses" in P2) && JSON.stringify(P2.facts.languages) === JSON.stringify(fx.doc.facts.languages) && JSON.stringify(P2.locked.identity) === JSON.stringify(fx.doc.locked.identity) && P2.locked.contact.email === fx.doc.locked.contact.email);
  { // focus types are gone: stored `lenses` and `onlyForLenses` are dropped on read, silently, and the input is not changed
    const withLimit = JSON.parse(JSON.stringify(fx.doc)); withLimit.facts.roles[0].bullets[0].onlyForLenses = [1];
    const before = JSON.stringify(withLimit), up = upgradeProfileDoc(withLimit, AT).profile as unknown as Record<string, any>;
    const v3 = JSON.parse(JSON.stringify(P2)) as Record<string, any>; v3.lenses = [{ id: 1, name: "Old", headline: "Old headline", leadTags: [], meta: v3.facts.roles[0].meta }]; v3.facts.roles[0].bullets[0].onlyForLenses = [1];
    const up3 = upgradeProfileDoc(v3, AT).profile as unknown as Record<string, any>;
    ok("focus types: a v0.0.1 document with focus types (and a focus-limited bullet) loads with no error and the data gone; the same for a format-3 document; the old note list gains nothing", !("lenses" in up) && !("onlyForLenses" in up.facts.roles[0].bullets[0]) && !("lenses" in up3) && !("onlyForLenses" in up3.facts.roles[0].bullets[0]) && JSON.stringify(withLimit) === before && (up.migrationNotes ?? []).every((n: { text: string }) => !/focus|lens/i.test(n.text)) && validateProfile2(up as never).length === 0);
  }
  const note = (id: string) => P2.migrationNotes?.find((n) => n.id === id);
  ok("upgrade: the old text, the sponsorship tick, the visa note, the avoided roles and the avoided levels are kept word for word in notes (nothing is lost)", note("work-authorisation")?.kept.rightToWork?.statement === "I have the right to work in the UK" && note("work-authorisation")?.kept.rightToWork?.visaNote === "UK citizen" && note("work-authorisation")?.kept.rightToWork?.needsSponsorship === false && JSON.stringify(note("roles-to-avoid")?.kept.avoidRoles) === '["Sales development","Recruitment consultant"]' && JSON.stringify(note("levels-to-avoid")?.kept.avoidLevels) === '["senior","intern"]' && JSON.stringify(note("levels-to-avoid")?.kept.levelsBefore) === '["mid","senior","staff"]');
  const ownV = (id: string) => P2.facts.roles.find((r) => r.id === id)!;
  ok("venture: the role whose bullets were ALL venture-only is an own-venture role (tag removed); the mixed role keeps the marker on its own bullet and its role flag stays off; ordinary roles are untouched", ownV("r3").ownVenture === true && ownV("r3").bullets.every((b) => !b.tags.includes("venture-only")) && ownV("r2").ownVenture === undefined && ownV("r2").bullets.map((b) => b.tags.includes("venture-only")).join() === "false,true,false" && ownV("r1").ownVenture === undefined);
  const before = old1.roles.filter((r) => r.status === "verified").flatMap((r) => r.bullets.filter((b) => b.status === "verified").map((b) => ({ id: b.id, ventureOnly: b.tags.includes("venture-only") }))), after = profileToPersona((S.loadProfile(o1.db) as { profile: Prof }).profile, new Date("2026-11-20T12:00:00Z")).bullets;
  ok("venture: every bullet the CV builder sees is venture-only exactly as before the upgrade (so CV selection behaves as before)", before.length === after.length && before.every((b) => after.find((a) => a.id === b.id)?.ventureOnly === b.ventureOnly) && after.filter((b) => b.ventureOnly).map((b) => b.id).join() === "b5,b7,b8");
  { // the cue reaches the text the agents get: a migrated all-venture role, a role set with the toggle, a mixed role
    const view = (S.loadProfile(o1.db) as { profile: Prof }).profile, line = (p: Prof, id: string) => profileToPersona(p, new Date("2026-11-20T12:00:00Z")).text.split("\n").find((l) => l.startsWith(`- [${id}]`)) ?? "";
    const tagged = (l: string) => /^- \[[^\]]+\] \[[^\]]*venture-only[^\]]*\]/.test(l);
    ok("venture cue: every bullet of the MIGRATED all-venture role carries venture-only in the persona text; the ordinary role's bullets do not", tagged(line(view, "b7")) && tagged(line(view, "b8")) && !tagged(line(view, "b1")));
    ok("venture cue: in the MIXED role only the marked bullet carries it, the role flag is off", tagged(line(view, "b5")) && !tagged(line(view, "b4")) && !tagged(line(view, "b6")) && !view.roles.find((r) => r.id === "r2")!.ownVenture);
    const t = JSON.parse(JSON.stringify(view)) as Prof; t.roles.find((r) => r.id === "r1")!.ownVenture = true; // the new toggle
    ok("venture cue: a role set with the toggle carries it on all its bullets (and keeps its own tags)", ["b1", "b2", "b3"].every((id) => tagged(line(t, id))) && line(t, "b4") === line(view, "b4"));
  }
  // 2. idempotent: open again, upgrade the upgraded document again
  const dbDoc = rowA.doc; o1.db.close();
  const o2 = await openStore(dataDir, { now: new Date("2026-12-01T10:00:00Z") });
  if (o2.status !== "ok") throw new Error("reopen failed");
  ok("upgrade twice: opening the upgraded database again runs no migration and changes nothing", o2.migrated.length === 0 && row(o2.db).doc === dbDoc && row(o2.db).profile_format === 3);
  ok("upgrade twice: running the upgrade over an upgraded document returns it unchanged, and upgrading the original twice gives the same document", JSON.stringify(upgradeProfileDoc(P2, AT).profile) === dbDoc && JSON.stringify(upgradeProfileDoc(fx.doc, AT).profile) === JSON.stringify(upgradeProfileDoc(fx.doc, AT).profile) && JSON.stringify(upgradeProfileDoc(fx.doc, AT).profile) === dbDoc && !upgradeProfileDoc(P2, AT).upgraded);
  // 3. the v1 (format 1) document and the job snapshot go through the same upgrade and agree with it
  const v1doc = upgradeProfileDoc(old1, AT).profile, v1view = upgradeView(old1).profile;
  ok("v1 document: format 1 upgrades to the same preferences as format 2 does; the job snapshot (the old view) upgrades to the same rules and roles", JSON.stringify(v1doc.preferences) === JSON.stringify(P2.preferences) && JSON.stringify(v1view.rules) === JSON.stringify(P2.preferences) && v1view.schemaVersion === 3 && v1view.roles.find((r) => r.id === "r3")?.ownVenture === true && JSON.stringify(upgradeView(v1view).profile) === JSON.stringify(v1view));
  ok("v1 document: the old snapshot file is not modified by reading it (the input object is untouched)", old1.schemaVersion === 1 && "rightToWork" in (old1.rules as object) && old1.roles[2].bullets[0].tags.includes("venture-only"));
  // 4. a page-shaped save loses nothing the page does not show
  const view = (S.loadProfile(o2.db) as { profile: Prof }).profile; view.identity.github = "github.com/jordan-example"; view.identity.website = "https://jordan.example.org"; view.rules.workAuthorisedCountries = ["GB", "EU/EEA"]; view.rules.sponsorshipEverywhere = false;
  const saved = S.saveProfile(o2.db, JSON.parse(JSON.stringify(view)), T1), q = S.loadProfileV2(o2.db) as { profile: import("../src/profile-v2.ts").Profile2 };
  ok("save: a page-shaped save keeps the notes, the own-venture flag, the internal bullet marker, the countries and the new contact fields, and the provenance", saved.ok && q.profile.migrationNotes?.length === 3 && q.profile.facts.roles.find((r) => r.id === "r3")?.ownVenture === true && q.profile.facts.roles.find((r) => r.id === "r2")!.bullets[1].tags.includes("venture-only") && q.profile.locked.contact.github === "github.com/jordan-example" && q.profile.locked.contact.website === "https://jordan.example.org" && JSON.stringify(q.profile.preferences.workAuthorisedCountries) === '["GB","EU/EEA"]' && q.profile.facts.roles[0].bullets[0].meta.sourceId === "s1" && JSON.stringify(q.profile.locked.contact.links) === '["https://example.com/jordan"]');
  const r2c = (await import("../src/profile-review.ts")).reviewCards(q.profile, T1).filter((c) => c.kind === "migration-note");
  ok("notes: each note shows as a card that can be dismissed, and a dismissed one stays dismissed", r2c.length === 3 && r2c.every((c) => c.options.join() === "dismiss") && (await import("../src/profile-review.ts")).reviewCards((await import("../src/profile-review.ts")).dismissCard(q.profile, "migration:roles-to-avoid"), T1).filter((c) => c.kind === "migration-note").length === 2);
  // 5. statements: only a clear authorisation maps; everything else leaves the list empty and says so in the note
  const rules = (statement: string, needs = false) => upgradeRules({ salaryFloor: null, location: {}, seniority: { levels: ["mid"], avoid: [] }, avoidRoles: [] }, { statement, needsSponsorship: needs }, AT);
  const sp = rules("Needs sponsorship in the UK", true), us = rules("I have the right to work in the UK", true), no = rules("Skilled Worker visa");
  ok("sponsorship: 'needs sponsorship in the UK' (or the old tick) NEVER becomes authorisation; the list stays empty, sponsorship-everywhere stays off, and the note tells the person to pick", sp.rules.workAuthorisedCountries.length === 0 && us.rules.workAuthorisedCountries.length === 0 && no.rules.workAuthorisedCountries.length === 0 && !sp.rules.sponsorshipEverywhere && /could not be turned into countries/.test(sp.notes[0].text) && sp.notes[0].kept.rightToWork?.statement === "Needs sponsorship in the UK" && !meetsStartGateOf(sp.rules));
  const pr = rules("My partner is eligible to work in the UK"), past = rules("I previously had the right to work in the UK");
  ok("uncertain statements (someone else, the past) leave the list empty and the original text is kept in the note", [pr, past].every((x, i) => x.rules.workAuthorisedCountries.length === 0 && x.notes.find((n) => n.id === "work-authorisation")?.kept.rightToWork?.statement === (i ? "I previously had the right to work in the UK" : "My partner is eligible to work in the UK")));
  ok("currency: a missing or invalid old currency becomes GBP (what the old app assumed) with a note; a valid one is kept", upgradeRules({ salaryFloor: { amount: 30000, currency: "" }, seniority: { levels: [] } }, { statement: "", needsSponsorship: false }, AT).rules.salaryFloor!.currency === "GBP" && upgradeRules({ salaryFloor: { amount: 30000, currency: "pounds" }, seniority: { levels: [] } }, { statement: "", needsSponsorship: false }, AT).notes[0].id === "salary-currency" && upgradeRules({ salaryFloor: { amount: 30000, currency: "EUR" }, seniority: { levels: [] } }, { statement: "", needsSponsorship: false }, AT).rules.salaryFloor!.currency === "EUR");
  const damaged = openDb(":memory:"); migrate(damaged, MIGRATIONS.slice(0, 5)); damaged.run("INSERT INTO profile(id, doc, profile_format, updated_at) VALUES (1, '{broken', 2, 't')");
  let failed = false; try { migrate(damaged, MIGRATIONS); } catch { failed = true; }
  ok("a document that cannot be read stops the migration with an error and the data stays as it was (no half upgrade)", failed && damaged.version() === 5 && row(damaged).doc === "{broken" && row(damaged).profile_format === 2);
  o2.db.close();
}
function meetsStartGateOf(r: import("../src/profile.ts").Rules) { return r.workAuthorisedCountries.length > 0 || r.sponsorshipEverywhere; }
{ // round 7: one size rule on every path; a hard fact that cannot be kept in the privacy list is refused, never saved unprotected
  const IH = await import("../src/store/identity-history.ts"), db = fresh(); const P = JSON.parse(JSON.stringify(priya));
  P.identity.website = "https://example.org/" + "a".repeat(2000);
  const refused = S.saveProfile(db, P, T0);
  ok("limit: a profile save with a 2,016-character website is REFUSED with a clear message (not saved, nothing added to the privacy list)", !refused.ok && /This link is too long to save/.test(JSON.stringify(refused)) && !db.get("SELECT 1 AS x FROM profile") && IH.loadHistory(db).length === 0);
  const P2 = JSON.parse(JSON.stringify(priya)); P2.identity.website = " ".repeat(8100) + "https://short.example.dev/";
  const okSave = S.saveProfile(db, P2, T0);
  ok("limit: the value is trimmed BEFORE it is measured: 8,100 spaces + a short address saves, and the short address is in the privacy list", okSave.ok && IH.loadHistory(db).some((f) => f.website === "short.example.dev"));
  const pad = IH.validateHistory([{ kind: "website", value: " ".repeat(8100) + "short.example.dev", first_seen: "t" }], T0), big = IH.validateHistory([{ kind: "website", value: "a.example/" + "b".repeat(100_000), first_seen: "t" }], T0);
  ok("limit: an archive row with an 8,100-space prefix and a short address validates to ONE row (not zero); one over the 100,000-character cap is rejected", pad.ok && pad.rows.length === 1 && pad.rows[0].value === "short.example.dev" && !big.ok);
  // an existing profile that already holds an over-limit value (made by an older version) still loads; the next save is refused explicitly until it is shortened
  const old = fresh(); const longP = JSON.parse(JSON.stringify(priya)); longP.identity.website = "https://example.org/" + "a".repeat(2100); const v2 = V.migrateV1ToV2(longP, T0.toISOString()); old.run("INSERT INTO profile(id, doc, profile_format, updated_at) VALUES (1, ?, 3, ?)", JSON.stringify(v2), T0.toISOString());
  const ld = S.loadProfile(old), again = ld.status === "ok" ? S.saveProfile(old, ld.profile, T1) : null;
  ok("limit: an over-limit value made by an older version still LOADS (nothing breaks); saving it again is refused with the same message until it is shortened", ld.status === "ok" && !!again && !again.ok && /too long to save/.test(JSON.stringify(again)));
  // the privacy list cannot be written: a specific message, nothing saved
  const pdb = fresh(), run = pdb.run.bind(pdb); (pdb as { run: unknown }).run = (sql: string, ...p: never[]) => { if (/INSERT OR IGNORE INTO identity_history/.test(sql)) throw new Error("disk full"); return (run as (s: string, ...a: unknown[]) => unknown)(sql, ...p); };
  const fail = S.saveProfile(pdb, priya, T0);
  ok("privacy list: when a save cannot write it, the message says so plainly (profile safe, nothing sent, restart / restore a backup) instead of a generic failure, and nothing is saved", !fail.ok && (fail as { errors: string[] }).errors[0] === IH.PRIVACY_SAVE_MESSAGE && /Settings > Your data/.test(IH.PRIVACY_SAVE_MESSAGE) && !pdb.get("SELECT 1 AS x FROM profile"));
}
rmSync(tmp, { recursive: true, force: true }); void assert;
console.log(failures === 0 ? "\nall profile-store-v2 tests passed" : `\n${failures} profile-store-v2 test(s) FAILED`); process.exit(failures === 0 ? 0 : 1);
