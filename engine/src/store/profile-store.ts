// The profile in the database (phase 2c). One document, saved whole in one transaction, so it is never half-written. Loading NEVER hands back a profile
// that fails validation or was written by a newer app: it says what is wrong instead (the app then offers the backup, step 2e).
// Schema v2 (design/PROFILE-SCHEMA-v2.md): the document is stored as v2, format number 3 since v0.0.2 (see profile-v2.ts). A document of an older format (v0.0.1 wrote 1 and 2) is upgraded
// ON READ by profile-upgrade.ts, and the database migration "profile for v0.0.2" rewrites it once at start-up (after the pre-migration backup).
// `loadProfile` / `saveProfile` keep the v1 SHAPE for every existing reader and writer; `loadProfileV2` / `saveProfileV2` are the v2 API.
import type { Db } from "./db.ts";
import { meetsStartGate, validateProfile, type Profile } from "../profile.ts";
import { PROFILE_V2_VERSION, applyV1Edit, enforcePlaceholderRule, migrateV1ToV2, toV1View, validateProfile2, validateStoredProfile2, type Profile2 } from "../profile-v2.ts";
import { upgradeProfileDoc } from "../profile-upgrade.ts";
import { PRIVACY_SAVE_MESSAGE, PrivacyListError, hardFactSizeProblems, recordFactsStrict, recordStoredProfile } from "./identity-history.ts";
import { unsupportedInProfile } from "../cv/html.ts";

export const PROFILE_FORMAT_LATEST = PROFILE_V2_VERSION;
export type SaveResult =
  | { ok: true; warnings: string[] }
  | { ok: false; errors: string[] };
export type LoadResult =
  | { status: "none" }
  | { status: "ok"; profile: Profile; updatedAt: string }
  | { status: "damaged"; reason: string }
  | { status: "too-new"; found: number; known: number };
export type LoadResult2 =
  | { status: "none" }
  | { status: "ok"; profile: Profile2; updatedAt: string; storedFormat: number }
  | { status: "damaged"; reason: string }
  | { status: "too-new"; found: number; known: number };

// Saving: a profile that is structurally wrong is refused and NOTHING is written (the previous profile stays). Unfinished work (drafts, a profile that does not yet
// meet the start gate, characters the CV font cannot print) is allowed, and reported as warnings so the screen can show them.
// A save in the v1 SHAPE (from the current profile page) is applied onto the stored v2 profile, so provenance, sources, languages and the rest are kept.
export function saveProfile(db: Db, profile: Profile, now: Date, o: { covers?: (cp: number) => boolean } = {}): SaveResult {
  const stored = db.get<{ profile_format: number }>("SELECT profile_format FROM profile WHERE id = 1");
  if (stored && stored.profile_format > PROFILE_FORMAT_LATEST) return { ok: false, errors: ["the saved profile was written by a newer version of the app and is not overwritten: update the app"] };
  const errors = validateProfile(profile, { requireDates: false });
  if (errors.length) return { ok: false, errors };
  const base = loadProfileV2(db), at = now.toISOString();
  const next = base.status === "ok" ? applyV1Edit(base.profile, profile, at) : migrateV1ToV2(profile, at);
  return saveProfileV2(db, next, now, o);
}
// `beforeWrite` and `afterWrite` run INSIDE the save's own transaction (this one: transactions do not nest). Talk uses them to recheck the revision and to consume a proposal together with the
// profile write; a throw from either rolls everything back and is passed on to the caller.
export type SaveHooks = { allowEmptyName?: boolean /* Talk: a first profile with no name yet */; covers?: (cp: number) => boolean; beforeWrite?: () => void; afterWrite?: () => void };
export function saveProfileV2(db: Db, profile: Profile2, now: Date, o: SaveHooks = {}): SaveResult {
  const stored = db.get<{ profile_format: number }>("SELECT profile_format FROM profile WHERE id = 1");
  if (stored && stored.profile_format > PROFILE_FORMAT_LATEST) return { ok: false, errors: ["the saved profile was written by a newer version of the app and is not overwritten: update the app"] };
  const errors = validateProfile2(profile, { requireDates: false }).filter((e) => !(o.allowEmptyName && e === "identity.name is empty"));
  if (errors.length) return { ok: false, errors };
  { const c0 = profile.locked.contact, big = hardFactSizeProblems({ name: profile.locked.identity.name, email: c0.email, phone: c0.phone, linkedin: c0.linkedin, github: c0.github, website: c0.website, links: c0.links }); if (big.length) return { ok: false, errors: big }; } // a hard fact the privacy list cannot hold is refused, never saved unprotected
  enforcePlaceholderRule(profile); // never store a trusted fact that holds a redaction placeholder (after the shape is known to be sound)
  const v1 = toV1View(profile), warnings: string[] = [];
  const gate = meetsStartGate(v1);
  if (!gate.ok) warnings.push(...gate.missing.map((m) => `not ready to build CVs yet: ${m}`));
  if (o.covers) for (const u of unsupportedInProfile(v1, o.covers)) warnings.push(`${u.where}: these characters cannot be printed in the CV font: ${u.chars.join(" ")}`);
  const doc = JSON.stringify(profile), c = profile.locked.contact;
  try { db.transaction(() => {
    o.beforeWrite?.();
    recordStoredProfile(db, now); // what is stored NOW (it may hold a value an older build allowed at any length) is kept before this save replaces it
    recordFactsStrict(db, { name: profile.locked.identity.name, email: c.email, phone: c.phone, linkedin: c.linkedin, github: c.github, website: c.website, links: c.links }, now); // every value ever saved is kept, for masking
    db.run("INSERT INTO profile(id, doc, profile_format, updated_at) VALUES (1, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET doc = excluded.doc, profile_format = excluded.profile_format, updated_at = excluded.updated_at", doc, PROFILE_FORMAT_LATEST, now.toISOString());
    o.afterWrite?.();
  }); } catch (e) { if (e instanceof PrivacyListError) return { ok: false, errors: [PRIVACY_SAVE_MESSAGE] }; throw e; } // the privacy list cannot be written: nothing was saved (the transaction rolled back)
  return { ok: true, warnings };
}

// Loading as v2: a v1 document is converted in memory (nothing is written).
export function loadProfileV2(db: Db): LoadResult2 {
  const row = db.get<{ doc: string; profile_format: number; updated_at: string }>("SELECT doc, profile_format, updated_at FROM profile WHERE id = 1");
  if (!row) return { status: "none" };
  if (row.profile_format > PROFILE_FORMAT_LATEST) return { status: "too-new", found: row.profile_format, known: PROFILE_FORMAT_LATEST };
  let doc: unknown;
  try { doc = JSON.parse(row.doc); } catch (e) { return { status: "damaged", reason: `the saved profile cannot be read: ${(e as Error).message}` }; }
  if (!doc || typeof doc !== "object") return { status: "damaged", reason: "the saved profile is not a profile" };
  let p2: Profile2;
  try { p2 = upgradeProfileDoc(doc, row.updated_at).profile; } catch (e) { return { status: "damaged", reason: `the saved profile cannot be read: ${(e as Error).message}` }; }
  const errors = validateStoredProfile2(p2, { requireDates: false }); // a first profile built by Talk has no name yet: that is unfinished, not damaged
  if (errors.length) return { status: "damaged", reason: `the saved profile is not valid: ${errors.slice(0, 3).join("; ")}` };
  enforcePlaceholderRule(p2); // after the shape is known to be sound
  return { status: "ok", profile: p2, updatedAt: row.updated_at, storedFormat: row.profile_format };
}

// Loading in the v1 SHAPE, for every reader that has not moved to v2 (pipeline, agents, CV builder, Telegram, the current profile page).
export function loadProfile(db: Db): LoadResult {
  const r = loadProfileV2(db);
  if (r.status !== "ok") return r;
  return { status: "ok", profile: toV1View(r.profile), updatedAt: r.updatedAt };
}
