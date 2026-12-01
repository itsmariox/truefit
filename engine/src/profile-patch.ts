// applyPatch (design/PROFILE-SCHEMA-v2.md section 7): the ONE door through which an agent changes a profile. CODE decides what is allowed, stamps provenance and records how to undo;
// the model only proposes ops. Interviewer writes to the locked block (name, contact, right to work) are always refused. Every interviewer op starts as `review` unless the caller
// passes a `confirmation` (the user pressed "Yes, save it" in the chat): then it is trusted, origin `said`, with the user's own words as the quote.
import { createHash } from "node:crypto";
import { validateProfile2 } from "./profile-v2.ts";
import type { Bullet2, Meta, Profile2, Role2, Skill2 } from "./profile-v2.ts";

export type Actor = "user" | "import" | "interviewer" | "system";
export type PatchOp =
  | { op: "addBullet"; roleId: string; text: string; tags?: string[] }
  | { op: "editBullet"; id: string; text: string; tags?: string[] }
  | { op: "removeBullet"; id: string }
  | { op: "removeSkill"; name: string }
  | { op: "removeFact"; kind: "education" | "language" | "certification" | "project"; id: string }
  | { op: "addRole"; id?: string; title: string; company: string; location?: string; start?: { y: number; m: number }; end?: { y: number; m: number } | "present" }
  | { op: "removeRole"; id: string }
  | { op: "addSkill"; name: string; group?: string }
  | { op: "addEducation"; text: string }
  | { op: "addLanguage"; name: string; level: "native" | "fluent" | "professional" | "basic" }
  | { op: "addCertification"; name: string; issuer?: string; year?: number }
  | { op: "addProject"; name: string; text: string }
  | { op: "editRole"; id: string; title?: string; company?: string; location?: string; start?: { y: number; m: number } | null; end?: { y: number; m: number } | "present" | null; ownVenture?: boolean }
  | { op: "editSkill"; name: string; newName?: string; group?: string }
  | { op: "editEducation"; id: string; text: string }
  | { op: "editLanguage"; id: string; name?: string; level?: "native" | "fluent" | "professional" | "basic" }
  | { op: "editCertification"; id: string; name?: string; issuer?: string; year?: number }
  | { op: "editProject"; id: string; name?: string; text?: string }
  // Undo operations: written by CODE when it records how to take a change back, never accepted from an agent. They restore the SAME ids, provenance and children.
  | { op: "restoreRole"; role: Role2; index: number }
  | { op: "restoreBullet"; roleId: string; bullet: Bullet2; index: number }
  | { op: "restoreSkill"; skill: Skill2; index: number }
  | { op: "restoreFact"; kind: "education" | "language" | "certification" | "project"; fact: { id: string }; index: number }
  | { op: "replaceFact"; kind: "role" | "bullet" | "skill" | "education" | "language" | "certification" | "project"; fact: Record<string, unknown> }
  | { op: "setLocked"; field: "name" | "city" | "country" | "email" | "phone" | "linkedin" | "github" | "website"; value: string };
export type Confirmation = { quote: string; at: string }; // the user's own words, captured by the app, never by the model
export type PatchResult = { ok: true; profile: Profile2; undo: PatchOp[]; touched: string[] } | { ok: false; reason: "locked" | "not_found" | "invalid" | "too_long" | "duplicate" | "stale"; detail: string };

let seq = 0; const nid = (p: string) => `${p}${Date.now().toString(36)}${(seq++).toString(36)}`;
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));
const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const MAX_OPS = 20, MAX_TEXT = 400;

type Listed = { id: string };
const listOf = (p: Profile2, kind: "education" | "language" | "certification" | "project"): (Listed & Record<string, unknown>)[] | null => (kind === "education" ? p.facts.education : kind === "language" ? p.facts.languages : kind === "certification" ? p.facts.certifications : kind === "project" ? p.facts.projects : null) as never;
// replaceFact: put a whole earlier version of one fact back (the undo of an edit). Returns the op that undoes THIS replacement.
function replaceFact(p: Profile2, op: Extract<PatchOp, { op: "replaceFact" }>): { undo: PatchOp; key: string } | null {
  const f = clone(op.fact) as Record<string, any>;
  if (op.kind === "role") { const r = p.facts.roles.find((x) => x.id === f.id); if (!r) return null; const { bullets, ...was } = clone(r); const keep = bullets; Object.keys(r).forEach((k) => { if (k !== "bullets") delete (r as Record<string, unknown>)[k]; }); Object.assign(r, f, { bullets: keep }); return { undo: { op: "replaceFact", kind: "role", fact: was }, key: r.id }; }
  if (op.kind === "bullet") { const role = p.facts.roles.find((x) => x.id === f.__role) ?? p.facts.roles.find((x) => x.bullets.some((b) => b.id === f.id)); const i = role ? role.bullets.findIndex((b) => b.id === f.id) : -1; if (!role || i < 0) return null; const was = { ...clone(role.bullets[i]), __role: role.id }; delete f.__role; role.bullets[i] = f as Bullet2; return { undo: { op: "replaceFact", kind: "bullet", fact: was }, key: f.id }; }
  if (op.kind === "skill") { const i = p.facts.skills.findIndex((s) => s.name === (f.__now ?? f.name)); if (i < 0) return null; const was = { ...clone(p.facts.skills[i]), __now: f.name }; delete f.__now; p.facts.skills[i] = f as Skill2; return { undo: { op: "replaceFact", kind: "skill", fact: was }, key: f.name }; }
  const list = listOf(p, op.kind); const i = list ? list.findIndex((x) => x.id === f.id) : -1; if (!list || i < 0) return null;
  const was = clone(list[i]); list[i] = f as never; return { undo: { op: "replaceFact", kind: op.kind, fact: was }, key: f.id };
}
// The revision of the facts a proposal was made against (the facts and the CVs they came from; NOT the hard facts, preferences, review dismissals or the change log, so editing those never
// makes a proposal stale). A proposal carries it; a patch applied with `expectRevision` is refused when the facts have changed since.
export const profileRevision = (p: Profile2): string => createHash("sha256").update(JSON.stringify({ f: p.facts, s: p.sources.map((x) => x.id) })).digest("hex").slice(0, 32);
export const STALE_MESSAGE = "Your profile changed after this was suggested, so it was not saved. Ask again and the suggestion will fit what is there now.";
const CODE_ONLY = new Set(["restoreRole", "restoreBullet", "restoreSkill", "restoreFact", "replaceFact"]);
const ymOk = (d: { y: number; m: number } | null | undefined) => d === null || d === undefined || (Number.isInteger(d.y) && d.y >= 1950 && d.y <= 2100 && Number.isInteger(d.m) && d.m >= 1 && d.m <= 12);
const one = (s: unknown, max: number) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, max);

export function applyPatch(prev: Profile2, ops: PatchOp[], actor: Actor, o: { now: string; confirmation?: Confirmation; expectRevision?: string }): PatchResult {
  if (!Array.isArray(ops) || ops.length === 0 || ops.length > MAX_OPS) return { ok: false, reason: "invalid", detail: `a patch has 1 to ${MAX_OPS} operations` };
  if (o.expectRevision !== undefined && profileRevision(prev) !== o.expectRevision) return { ok: false, reason: "stale", detail: STALE_MESSAGE };
  if ((actor === "interviewer" || actor === "import") && ops.some((x) => CODE_ONLY.has((x as { op: string })?.op))) return { ok: false, reason: "invalid", detail: "that operation is not one an agent may use" };
  const p = clone(prev), undo: PatchOp[] = [], touched: string[] = [];
  const needYes = () => actor === "interviewer" && !o.confirmation;
  const meta = (): Meta => {
    if (actor === "interviewer") return o.confirmation ? { origin: "said", trust: "trusted", addedAt: o.now, confirmedIn: "conversation", quote: o.confirmation.quote.slice(0, 500), acceptedAt: o.confirmation.at, acceptedBy: "user" } : { origin: "said", trust: "review", addedAt: o.now };
    if (actor === "import") return { origin: "cv", trust: "review", addedAt: o.now };
    return { origin: "typed", trust: "trusted", addedAt: o.now };
  };
  const findBullet = (id: string) => { for (const r of p.facts.roles) { const i = r.bullets.findIndex((b) => b.id === id); if (i >= 0) return { r, i }; } return null; };
  for (const op of ops) {
    if (op.op === "setLocked") { // hard facts: only the user, ever
      if (actor !== "user") return { ok: false, reason: "locked", detail: `${op.field} is a hard fact: only you can change it` };
      const L = p.locked, v = String(op.value ?? "").slice(0, 200);
      if (op.field === "name" || op.field === "city" || op.field === "country") { undo.push({ op: "setLocked", field: op.field, value: L.identity[op.field] }); L.identity[op.field] = v; }
      else { undo.push({ op: "setLocked", field: op.field, value: L.contact[op.field] ?? "" }); if (v) L.contact[op.field] = v; else delete L.contact[op.field]; }
      touched.push(op.field); continue;
    }
    if (op.op === "removeRole") { if (needYes()) return { ok: false, reason: "invalid", detail: "a removal needs the user's yes" }; const i = p.facts.roles.findIndex((r) => r.id === op.id); if (i < 0) return { ok: false, reason: "not_found", detail: "that role does not exist" }; undo.push({ op: "restoreRole", role: clone(p.facts.roles[i]), index: i }); p.facts.roles.splice(i, 1); touched.push(op.id); continue; }
    if (op.op === "restoreRole") { if (p.facts.roles.some((r) => r.id === op.role?.id)) return { ok: false, reason: "duplicate", detail: "that role is already there" }; p.facts.roles.splice(Math.min(Math.max(0, op.index | 0), p.facts.roles.length), 0, clone(op.role)); undo.push({ op: "removeRole", id: op.role.id }); touched.push(op.role.id); continue; }
    if (op.op === "restoreBullet") { const r = p.facts.roles.find((x) => x.id === op.roleId); if (!r) return { ok: false, reason: "not_found", detail: "that role does not exist" }; if (r.bullets.some((b) => b.id === op.bullet?.id)) return { ok: false, reason: "duplicate", detail: "that achievement is already there" }; r.bullets.splice(Math.min(Math.max(0, op.index | 0), r.bullets.length), 0, clone(op.bullet)); undo.push({ op: "removeBullet", id: op.bullet.id }); touched.push(op.bullet.id); continue; }
    if (op.op === "restoreSkill") { if (p.facts.skills.some((s) => s.name === op.skill?.name)) return { ok: false, reason: "duplicate", detail: "that skill is already there" }; p.facts.skills.splice(Math.min(Math.max(0, op.index | 0), p.facts.skills.length), 0, clone(op.skill)); undo.push({ op: "removeSkill", name: op.skill.name }); touched.push(op.skill.name); continue; }
    if (op.op === "restoreFact") { const list = listOf(p, op.kind); if (!list) return { ok: false, reason: "invalid", detail: "unknown kind" }; if (list.some((x) => x.id === op.fact?.id)) return { ok: false, reason: "duplicate", detail: "that item is already there" }; list.splice(Math.min(Math.max(0, op.index | 0), list.length), 0, clone(op.fact)); undo.push({ op: "removeFact", kind: op.kind, id: op.fact.id }); touched.push(op.fact.id); continue; }
    if (op.op === "replaceFact") { const r = replaceFact(p, op); if (!r) return { ok: false, reason: "not_found", detail: "that item does not exist" }; undo.push(r.undo); touched.push(r.key); continue; }
    if (op.op === "editRole") {
      const r = p.facts.roles.find((x) => x.id === op.id); if (!r) return { ok: false, reason: "not_found", detail: "that role does not exist" };
      const title = op.title === undefined ? r.title : one(op.title, 120), company = op.company === undefined ? r.company : one(op.company, 120);
      if (!title || !company) return { ok: false, reason: "invalid", detail: "a role needs a title and a company" };
      if (!ymOk(op.start) || (op.end !== undefined && op.end !== "present" && !ymOk(op.end))) return { ok: false, reason: "invalid", detail: "that date is not a real month" };
      if (p.facts.roles.some((x) => x.id !== r.id && norm(x.title) === norm(title) && norm(x.company) === norm(company))) return { ok: false, reason: "duplicate", detail: "that role is already there" };
      const { bullets: _b, ...before } = clone(r); void _b; undo.push({ op: "replaceFact", kind: "role", fact: before });
      r.title = title; r.company = company; if (op.location !== undefined) r.location = one(op.location, 120); if (op.start !== undefined) r.start = op.start; if (op.end !== undefined) r.end = op.end;
      if (op.ownVenture !== undefined) { if (op.ownVenture) r.ownVenture = true; else delete r.ownVenture; }
      r.meta = meta(); touched.push(r.id); continue;
    }
    if (op.op === "editSkill") {
      const i = p.facts.skills.findIndex((s) => s.name === op.name); if (i < 0) return { ok: false, reason: "not_found", detail: "that skill does not exist" };
      const name = op.newName === undefined ? op.name : one(op.newName, 60); if (!name) return { ok: false, reason: "invalid", detail: "a skill needs a name" };
      if (p.facts.skills.some((s, j) => j !== i && norm(s.name) === norm(name))) return { ok: false, reason: "duplicate", detail: "that skill is already there" };
      undo.push({ op: "replaceFact", kind: "skill", fact: { ...clone(p.facts.skills[i]), __now: name } });
      const s0 = p.facts.skills[i]; s0.name = name; if (op.group !== undefined) { if (op.group.trim()) s0.group = op.group.trim().slice(0, 40); else delete s0.group; } s0.meta = meta(); touched.push(name); continue;
    }
    if (op.op === "editEducation" || op.op === "editLanguage" || op.op === "editCertification" || op.op === "editProject") {
      const kind = op.op === "editEducation" ? "education" : op.op === "editLanguage" ? "language" : op.op === "editCertification" ? "certification" : "project";
      const list = listOf(p, kind)!, x = list.find((q) => q.id === op.id) as Record<string, unknown> | undefined; if (!x) return { ok: false, reason: "not_found", detail: "that item does not exist" };
      undo.push({ op: "replaceFact", kind, fact: clone(x) });
      if (op.op === "editEducation") { const t = one(op.text, MAX_TEXT); if (!t) return { ok: false, reason: "invalid", detail: "text is empty" }; x.text = t; }
      else if (op.op === "editLanguage") { if (op.name !== undefined) { const n = one(op.name, 60); if (!n) return { ok: false, reason: "invalid", detail: "a language needs a name" }; if (p.facts.languages.some((l) => l.id !== op.id && norm(l.name) === norm(n))) return { ok: false, reason: "duplicate", detail: "that language is already there" }; x.name = n; } if (op.level !== undefined) x.level = op.level; }
      else if (op.op === "editCertification") { if (op.name !== undefined) { const n = one(op.name, 120); if (!n) return { ok: false, reason: "invalid", detail: "a certificate needs a name" }; x.name = n; } if (op.issuer !== undefined) { if (one(op.issuer, 120)) x.issuer = one(op.issuer, 120); else delete x.issuer; } if (op.year !== undefined) { if (op.year) x.year = op.year; else delete x.year; } }
      else { if (op.name !== undefined) { const n = one(op.name, 120); if (!n) return { ok: false, reason: "invalid", detail: "a project needs a name" }; x.name = n; } if (op.text !== undefined) { const t = one(op.text, MAX_TEXT); if (!t) return { ok: false, reason: "invalid", detail: "text is empty" }; x.text = t; } }
      x.meta = meta(); touched.push(op.id); continue;
    }
    if (op.op === "addRole") {
      const title = String(op.title ?? "").replace(/\s+/g, " ").trim().slice(0, 120), company = String(op.company ?? "").replace(/\s+/g, " ").trim().slice(0, 120);
      if (!title || !company) return { ok: false, reason: "invalid", detail: "a role needs a title and a company" };
      const ymOk = (d: { y: number; m: number } | undefined) => !d || (Number.isInteger(d.y) && d.y >= 1950 && d.y <= 2100 && Number.isInteger(d.m) && d.m >= 1 && d.m <= 12);
      if (!ymOk(op.start) || (op.end !== "present" && !ymOk(op.end as { y: number; m: number } | undefined))) return { ok: false, reason: "invalid", detail: "that date is not a real month" };
      if (p.facts.roles.some((r) => norm(r.title) === norm(title) && norm(r.company) === norm(company))) return { ok: false, reason: "duplicate", detail: "that role is already there" };
      const r = { id: op.id && /^r[a-z0-9]{4,24}$/i.test(op.id) && !p.facts.roles.some((x) => x.id === op.id) ? op.id : nid("r"), title, company, location: String(op.location ?? "").trim().slice(0, 120), start: op.start ?? null, end: op.end ?? null, bullets: [], meta: meta() };
      p.facts.roles.push(r); undo.push({ op: "removeRole", id: r.id }); touched.push(r.id); continue;
    }
    if (op.op === "removeSkill") { const i = p.facts.skills.findIndex((s) => s.name === op.name); if (i < 0) return { ok: false, reason: "not_found", detail: "that skill does not exist" }; if (needYes()) return { ok: false, reason: "invalid", detail: "a removal needs the user's yes" }; undo.push({ op: "restoreSkill", skill: clone(p.facts.skills[i]), index: i }); p.facts.skills.splice(i, 1); touched.push(op.name); continue; }
    if (op.op === "removeFact") { if (needYes()) return { ok: false, reason: "invalid", detail: "a removal needs the user's yes" }; const list = listOf(p, op.kind); if (!list) return { ok: false, reason: "invalid", detail: "unknown kind" }; const i = list.findIndex((x) => x.id === op.id); if (i < 0) return { ok: false, reason: "not_found", detail: "that item does not exist" }; undo.push({ op: "restoreFact", kind: op.kind, fact: clone(list[i]), index: i }); list.splice(i, 1); touched.push(op.id); continue; }
    const text = "text" in op ? op.text : "name" in op ? op.name : "";
    if (typeof text !== "string" || text.length > MAX_TEXT || ("text" in op && !text.trim())) return { ok: false, reason: text.length > MAX_TEXT ? "too_long" : "invalid", detail: "text is empty or longer than 400 characters" };
    if (op.op === "addBullet") {
      const r = p.facts.roles.find((x) => x.id === op.roleId); if (!r) return { ok: false, reason: "not_found", detail: "that role does not exist" };
      if (r.bullets.some((b) => norm(b.text) === norm(op.text))) return { ok: false, reason: "duplicate", detail: "that achievement is already there" };
      const b = { id: nid("b"), text: op.text.trim(), tags: (op.tags ?? []).map((t) => String(t).toLowerCase().slice(0, 30)).slice(0, 3), meta: meta() }; r.bullets.push(b); undo.push({ op: "removeBullet", id: b.id }); touched.push(b.id);
    } else if (op.op === "editBullet") {
      const f = findBullet(op.id); if (!f) return { ok: false, reason: "not_found", detail: "that achievement does not exist" };
      undo.push({ op: "replaceFact", kind: "bullet", fact: { ...clone(f.r.bullets[f.i]), __role: f.r.id } }); f.r.bullets[f.i] = { ...f.r.bullets[f.i], text: op.text.trim(), ...(op.tags ? { tags: op.tags.map((t) => String(t).toLowerCase().slice(0, 30)).slice(0, 3) } : {}), meta: meta() }; touched.push(op.id);
    } else if (op.op === "removeBullet") {
      const f = findBullet(op.id); if (!f) return { ok: false, reason: "not_found", detail: "that achievement does not exist" };
      if (needYes()) return { ok: false, reason: "invalid", detail: "a removal needs the user's yes" };
      undo.push({ op: "restoreBullet", roleId: f.r.id, bullet: clone(f.r.bullets[f.i]), index: f.i }); f.r.bullets.splice(f.i, 1); touched.push(op.id);
    } else if (op.op === "addSkill") {
      if (p.facts.skills.some((s) => norm(s.name) === norm(op.name))) return { ok: false, reason: "duplicate", detail: "that skill is already there" };
      p.facts.skills.push({ name: op.name.trim(), ...(op.group ? { group: op.group.trim().slice(0, 40) } : {}), meta: meta() }); undo.push({ op: "removeSkill", name: op.name.trim() }); touched.push(op.name);
    } else if (op.op === "addEducation") {
      const e = { id: nid("e"), text: op.text.trim(), meta: meta() }; p.facts.education.push(e); undo.push({ op: "removeFact", kind: "education", id: e.id }); touched.push(e.id);
    } else if (op.op === "addLanguage") {
      if (p.facts.languages.some((l) => norm(l.name) === norm(op.name))) return { ok: false, reason: "duplicate", detail: "that language is already there" };
      const l = { id: nid("l"), name: op.name.trim(), level: op.level, meta: meta() }; p.facts.languages.push(l); undo.push({ op: "removeFact", kind: "language", id: l.id }); touched.push(l.id);
    } else if (op.op === "addCertification") {
      const c = { id: nid("c"), name: op.name.trim(), ...(op.issuer ? { issuer: op.issuer.trim() } : {}), ...(op.year ? { year: op.year } : {}), meta: meta() }; p.facts.certifications.push(c); undo.push({ op: "removeFact", kind: "certification", id: c.id }); touched.push(c.id);
    } else if (op.op === "addProject") {
      const j = { id: nid("j"), name: op.name.trim(), text: op.text.trim(), tags: [] as string[], meta: meta() }; p.facts.projects.push(j); undo.push({ op: "removeFact", kind: "project", id: j.id }); touched.push(j.id);
    } else return { ok: false, reason: "invalid", detail: "unknown operation" };
  }
  const errors = validateProfile2(p, { requireDates: false }).filter((e) => !/identity\.name is empty/.test(e) || p.locked.identity.name.trim());
  if (errors.length) return { ok: false, reason: "invalid", detail: errors[0] };
  p.log = [...p.log, { at: o.now, actor: actor === "interviewer" ? "interviewer" as const : actor === "import" ? "import" as const : actor === "system" ? "system" as const : "user" as const, summary: `${actor}: ${ops.map((x) => x.op).join(", ")}`, before: undo.slice().reverse() }].slice(-500);
  return { ok: true, profile: p, undo: undo.slice().reverse(), touched };
}
