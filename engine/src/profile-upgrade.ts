// Upgrading profiles written by v0.0.1 (format 1 and 2) to the v0.0.2 format (3). ONE pure function for every entry point (opening the database, a restored backup, an imported
// export, a job's old profile snapshot), so they cannot disagree. No clock, no files: the same input always gives the same output, and upgrading a format-3 document does nothing,
// so running it twice is the same as running it once. Nothing is thrown away silently: what cannot be carried over is kept word for word in `migrationNotes`.
//
// What changes (v0.0.1 -> v0.0.2):
//  - "right to work" (free text + a sponsorship tick) becomes `workAuthorisedCountries`. It maps ONLY when the text clearly says the person may work in a named country
//    ("I have the right to work in the UK" -> GB). Anything that mentions sponsorship, a visa, a permit, a condition or a negative stays empty, so the start gate asks the person.
//  - "levels to avoid" is dropped and its levels are taken off the list of levels the person would take. "Roles to avoid" is dropped. Both are kept in a note.
//  - the salary floor keeps its amount; the currency stays (v0.0.1 only ever wrote GBP; a missing or invalid one becomes GBP, as the old app assumed).
//  - a role whose bullets are ALL tagged "venture-only" becomes `ownVenture: true` (the tag is removed from its bullets). A mixed role keeps the tag on those bullets (not shown in the
//    app) and its role flag stays false, so each bullet is treated exactly as before.
import { migrateV1ToV2, PROFILE_V2_VERSION } from "./profile-v2.ts";
import type { MigrationNote, Profile2 } from "./profile-v2.ts";
import { PROFILE_SCHEMA_VERSION } from "./profile.ts";
import type { Profile, Rules } from "./profile.ts";
import { countryName, fold, isCurrencyCode, resolveCountry } from "./profile-countries.ts";

type Loose = Record<string, any>; // old documents are read defensively: they were valid for the old rules, nothing more is promised
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));
const arr = (x: unknown): any[] => (Array.isArray(x) ? x : []);
const str = (x: unknown): string => (typeof x === "string" ? x : "");

// ---------- right to work text -> countries ----------
// Only a clear, CURRENT statement about the person themself maps. Every sentence must be one of the whole-sentence forms below ("I have the right to work in the UK", "Authorised to work in
// Spain", "British citizen" only when the nationality is a country name we know, such as "UK citizen"). Anything else that talks about work, rights or citizenship (someone else, the past,
// a maybe, a plan, a visa, a condition, a negative) makes the whole answer EMPTY, and the person is asked. A sentence that says nothing about any of that is ignored.
const BLOCK = /\b(?:sponsor\w*|visas?|permits?|needs?|needed|requir\w*|not|no|never|without|unless|until|pending|apply\w*|expir\w*|limited|temporar\w*|restrict\w*|condition\w*|subject|depend\w*|student|graduate|dependants?|tier|skilled|cannot|can't|don't|won't|if|but|only|previously|formerly|used|had|was|were|may|might|will|would|could|should|hope\w*|plan\w*|expect\w*|soon|future|partner|spouse|wife|husband|family|friend|colleague|employer|he|she|they|his|her|their|my\s+\w+)\b|n['\u2019]t\b|[()]/i;
const SUBJ = "(?:(?:i am|i'm|i)\\s+)?(?:(?:currently|fully|legally)\\s+)*";
const RIGHT = new RegExp(`^${SUBJ}(?:(?:have|hold)\\s+)?(?:the\\s+|full\\s+|unrestricted\\s+)*right to work\\s+(?:legally\\s+)?(?:in|within)\\s+(.+)$`, "i");
const ELIGIBLE = new RegExp(`^${SUBJ}(?:eligible|authori[sz]ed|permitted|entitled|allowed|able) to work\\s+(?:legally\\s+)?(?:in|within)\\s+(.+)$`, "i");
const CITIZEN_OF = new RegExp(`^${SUBJ}(?:an?\\s+)?(?:citizen|national) of\\s+(.+)$`, "i");
const CITIZEN = new RegExp(`^${SUBJ}(?:an?\\s+)?(.+?)\\s+(?:citizen|national)$`, "i");
const TOPIC = /\b(?:work\w*|rights?|eligib\w+|authori[sz]\w+|citizen\w*|nationals?|permitted|allowed|entitled)\b/i;
// "British citizen" (nationality word + citizen) is a clear statement about the person; only these common nationality words are read, anything else stays empty.
const DEMONYM: Record<string, string> = Object.assign(Object.create(null) as Record<string, string>, { british: "GB", irish: "IE", american: "US", canadian: "CA", australian: "AU", "new zealand": "NZ", german: "DE", french: "FR", spanish: "ES", italian: "IT", dutch: "NL", polish: "PL", portuguese: "PT", swedish: "SE" });
const NOISE = /^(?:(?:the|and|also)\s+)+/i;
export function parseWorkAuthorisation(statement: string, needsSponsorship = false): string[] {
  if (needsSponsorship || !statement.trim()) return [];
  const found: string[] = [];
  for (const raw of statement.split(/[.;!\n]+/).map((s) => s.trim()).filter(Boolean)) {
    if (BLOCK.test(raw)) return [];
    const m = raw.match(RIGHT) ?? raw.match(ELIGIBLE) ?? raw.match(CITIZEN_OF) ?? raw.match(CITIZEN), cit = !m ? null : !(RIGHT.test(raw) || ELIGIBLE.test(raw) || CITIZEN_OF.test(raw));
    if (!m) { if (TOPIC.test(raw)) return []; continue; } // unclear talk about work or rights: map nothing. A sentence on another subject (for example "Happy to relocate") is ignored.
    const codes: string[] = [];
    for (const part of m[1].split(/\s*(?:,|&|\band\b|\bplus\b)\s*/i).map((x) => x.replace(NOISE, "").trim()).filter(Boolean)) {
      const code = resolveCountry(part) ?? (cit && Object.hasOwn(DEMONYM, part.toLowerCase()) ? DEMONYM[part.toLowerCase()] : undefined);
      if (!code) return []; // a part we cannot tell: map nothing
      codes.push(code);
    }
    if (!codes.length) return [];
    found.push(...codes);
  }
  return [...new Set(found)];
}

// ---------- rules ----------
type Upgraded = { rules: Rules; notes: MigrationNote[] };
export function upgradeRules(old: Loose, rtw: { statement: string; needsSponsorship: boolean; visaNote?: string }, at: string): Upgraded {
  const notes: MigrationNote[] = [], o = old ?? {};
  // salary: the amount is kept; the currency stays unless it is missing or not a currency code (then GBP, as the old app assumed)
  const f = o.salaryFloor && typeof o.salaryFloor === "object" ? o.salaryFloor : null;
  let salaryFloor: Rules["salaryFloor"] = null;
  if (f && Number.isFinite(Number(f.amount)) && Number(f.amount) >= 0) {
    const cur = str(f.currency).trim().toUpperCase();
    salaryFloor = { amount: Number(f.amount), currency: isCurrencyCode(cur) ? cur : "GBP" };
    if (cur && !isCurrencyCode(cur)) notes.push({ id: "salary-currency", at, text: `Your pay floor was saved in "${str(f.currency)}", which is not a currency code. It is now in GBP. Check the currency under What I want.`, kept: {} });
  }
  // levels: the avoided ones come off the list of levels you'd take
  const avoid = arr(o.seniority?.avoid).map(str).filter(Boolean), before = arr(o.seniority?.levels).map(str).filter(Boolean);
  const avoidKeys = new Set(avoid.map(fold)), levels = [...new Set(before.filter((l) => !avoidKeys.has(fold(l))))];
  if (avoid.length) {
    const taken = before.filter((l) => avoidKeys.has(fold(l)));
    notes.push({ id: "levels-to-avoid", at, text: `"Levels to avoid" has been removed. You had avoided: ${avoid.join(", ")}.${taken.length ? ` Taken off the levels you'd take: ${taken.join(", ")}.` : ""}${levels.length ? "" : " Pick at least one level you'd take under What I want."}`, kept: { avoidLevels: avoid, levelsBefore: before } });
  }
  const avoidRoles = arr(o.avoidRoles).map(str).filter(Boolean);
  if (avoidRoles.length) notes.push({ id: "roles-to-avoid", at, text: `"Roles to avoid" has been removed. You had: ${avoidRoles.join("; ")}.`, kept: { avoidRoles } });
  // right to work
  const countries = parseWorkAuthorisation(rtw.statement, rtw.needsSponsorship);
  if (rtw.statement.trim() || rtw.needsSponsorship || rtw.visaNote?.trim()) {
    const said = rtw.statement.trim() ? ` Your old text was: "${rtw.statement.trim()}".` : "", visa = rtw.visaNote?.trim() ? ` Your visa note was: "${rtw.visaNote.trim()}".` : "";
    notes.push({ id: "work-authorisation", at, kept: { rightToWork: { statement: rtw.statement, needsSponsorship: rtw.needsSponsorship, ...(rtw.visaNote ? { visaNote: rtw.visaNote } : {}) } },
      text: countries.length
        ? `Your right to work is now a list of countries: ${countries.map(countryName).join(", ")}. Anywhere else, you'd need sponsorship.${said}${visa}`
        : `Your right to work is now a list of countries where you can work without sponsorship. Your old text could not be turned into countries with certainty, so the list is empty. Pick the countries under What I want, or tick "I need sponsorship in every country".${said}${visa}` });
  }
  const loc = o.location ?? {};
  const rules: Rules = {
    salaryFloor,
    location: { current: str(loc.current), targets: arr(loc.targets).map(str), workModes: arr(loc.workModes), cvLocationLines: arr(loc.cvLocationLines).map(str) },
    seniority: { levels }, workAuthorisedCountries: countries, sponsorshipEverywhere: false,
    ...(o.availability !== undefined ? { availability: o.availability } : {}),
  };
  return { rules, notes };
}

// ---------- own venture ----------
const VENTURE = "venture-only";
export function liftVenture<R extends { ownVenture?: boolean; bullets?: { tags?: string[] }[] }>(roles: R[]): void {
  for (const r of roles) {
    const bs = r.bullets ?? [];
    if (r.ownVenture || !bs.length || !bs.every((b) => (b.tags ?? []).includes(VENTURE))) continue; // a mixed role keeps the marker on its bullets, the role flag stays off
    r.ownVenture = true;
    for (const b of bs) b.tags = (b.tags ?? []).filter((t) => t !== VENTURE);
  }
}

// ---------- the old v1-shaped view (what a v0.0.1 job keeps as its profile snapshot) -> the new view ----------
export function upgradeView(old: Loose, at = "1970-01-01T00:00:00.000Z"): { profile: Profile; notes: MigrationNote[] } {
  if (old?.schemaVersion === PROFILE_SCHEMA_VERSION) return { profile: old as Profile, notes: [] };
  const v = clone(old) as Loose, rt = v.rules?.rightToWork ?? {};
  const { rules, notes } = upgradeRules(v.rules, { statement: str(rt.statement), needsSponsorship: !!rt.needsSponsorship }, at);
  liftVenture(arr(v.roles));
  return { profile: { ...v, schemaVersion: PROFILE_SCHEMA_VERSION, rules } as Profile, notes };
}

// ---------- any stored document -> format 3 ----------
// The shape decides, not the number in the file (a v2 document has `locked` and `facts`; a v1 document has `identity` and `rules`): the format column of the database row and the
// schemaVersion inside the document are both trusted only as far as the shape agrees.
// Focus types (v0.0.1 "lenses") are gone. A stored document may still hold them: `lenses` and the bullets' `onlyForLenses` are dropped when the document is read, with no error and no note
// (a bullet that was limited to a focus type is now an ordinary bullet). The stored row is rewritten without them the next time the profile is saved. This is the ONLY place that knows the old names.
const hasFocusData = (d: Loose): boolean => "lenses" in d || arr(d.facts?.roles).some((r: Loose) => arr(r?.bullets).some((b: Loose) => b && "onlyForLenses" in b));
const dropFocusData = <T extends Loose>(d: T): T => {
  if (!hasFocusData(d)) return d;
  const o = clone(d) as Loose; delete o.lenses;
  for (const r of arr(o.facts?.roles)) for (const b of arr(r?.bullets)) if (b) delete b.onlyForLenses;
  return o as T;
};
export function upgradeProfileDoc(doc: unknown, at: string): { profile: Profile2; upgraded: boolean } {
  const d = doc as Loose;
  if (!d || typeof d !== "object") throw new Error("the saved profile is not a profile");
  if (d.locked && d.facts) {
    if (d.schemaVersion === PROFILE_V2_VERSION) return { profile: dropFocusData(d) as Profile2, upgraded: false };
    if (d.schemaVersion !== 2) throw new Error(`the saved profile has format ${d.schemaVersion}, which this app does not know`);
    const o = dropFocusData(clone(d) as Loose), work = o.locked?.work ?? {};
    const { rules, notes } = upgradeRules(o.preferences, { statement: str(work.rightToWork), needsSponsorship: !!work.needsSponsorship, visaNote: str(work.visaNote) || undefined }, at);
    if (o.locked) delete o.locked.work;
    o.preferences = rules; o.schemaVersion = PROFILE_V2_VERSION;
    liftVenture(arr(o.facts?.roles));
    if (notes.length) o.migrationNotes = [...arr(o.migrationNotes), ...notes];
    return { profile: o as Profile2, upgraded: true };
  }
  if (d.identity && d.rules) {
    const { profile, notes } = upgradeView(d, at), p2 = migrateV1ToV2(profile, at);
    if (notes.length) p2.migrationNotes = notes;
    return { profile: p2, upgraded: true };
  }
  throw new Error("the saved profile is not a profile");
}
