// Talk, the Interviewer's two code-side halves: what it is SHOWN (the facts of the profile, never the hard facts or the preferences) and what it MAY PROPOSE (the model's answer turned into patch operations
// through an allow-list: anything else it writes, such as a change to a hard fact, is simply dropped). Pure functions.
import type { PatchOp } from "./profile-patch.ts";
import type { Profile2 } from "./profile-v2.ts";
import { reviewCards } from "./profile-review.ts";

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const when = (d: { y: number; m: number } | "present" | null) => (d === "present" ? "now" : d ? `${MON[d.m - 1]} ${d.y}` : "?");
const look = (m: { trust: string }) => (m.trust === "review" ? " [needs a look]" : "");
// The facts block. No name, no contact details, no preferences, no do-not-use items: only the facts the Interviewer may change.
export function factsText(p: Profile2): string {
  const f = p.facts, out: string[] = [];
  out.push("Experience:"); if (!f.roles.length) out.push("  (none yet)");
  for (const r of f.roles) { out.push(`  [${r.id}] ${r.title} at ${r.company}${r.location ? `, ${r.location}` : ""}, ${when(r.start)} to ${when(r.end)}${r.ownVenture ? " (own venture)" : ""}${look(r.meta)}`); for (const b of r.bullets) out.push(`    [${b.id}] ${b.text}${look(b.meta)}`); }
  out.push("Skills: " + (f.skills.map((s) => `${s.name}${look(s.meta)}`).join("; ") || "(none yet)"));
  out.push("Studies:"); for (const e of f.education) out.push(`  [${e.id}] ${e.text}${look(e.meta)}`); if (!f.education.length) out.push("  (none yet)");
  out.push("Languages:"); for (const l of f.languages) out.push(`  [${l.id}] ${l.name}, ${l.level}${look(l.meta)}`); if (!f.languages.length) out.push("  (none yet)");
  out.push("Certificates:"); for (const c of f.certifications) out.push(`  [${c.id}] ${[c.name, c.issuer, c.year].filter(Boolean).join(", ")}${look(c.meta)}`); if (!f.certifications.length) out.push("  (none yet)");
  out.push("Projects:"); for (const j of f.projects) out.push(`  [${j.id}] ${j.name}: ${j.text}${look(j.meta)}`); if (!f.projects.length) out.push("  (none yet)");
  return out.join("\n");
}
export const reviewText = (p: Profile2, now: Date): string => reviewCards(p, now).filter((c) => c.kind !== "locked-check" && c.kind !== "migration-note").slice(0, 12).map((c) => `- ${c.message}`).join("\n") || "(nothing flagged)";
export type InterviewerInput = { facts: string; review: string; conversation: { role: "user" | "assistant"; text: string }[]; message: string };
export const CONTEXT_MESSAGES = 10;
export function interviewerInput(p: Profile2, history: { role: "user" | "assistant"; text: string }[], message: string, now: Date): InterviewerInput {
  return { facts: factsText(p), review: reviewText(p, now), conversation: history.slice(-CONTEXT_MESSAGES).map((m) => ({ role: m.role, text: m.text })), message };
}

type Raw = Record<string, unknown>;
const s = (x: unknown, n = 400) => (typeof x === "string" && x.trim() ? x.trim().slice(0, n) : undefined);
const int = (x: unknown) => (Number.isInteger(x) ? (x as number) : undefined);
const ym = (y: unknown, m: unknown) => (int(y) !== undefined ? { y: int(y)!, m: int(m) ?? 1 } : undefined);
const LEVELS = ["native", "fluent", "professional", "basic"] as const;
let seq = 0;
export type FromModel = { ops: PatchOp[]; reply: string; dropped: number };
export function opsFromModel(answer: unknown, o: { max?: number } = {}): FromModel {
  const a = (answer && typeof answer === "object" ? answer : {}) as Raw, list = Array.isArray(a.ops) ? (a.ops as Raw[]) : [], ops: PatchOp[] = [], refs = new Map<string, string>();
  let dropped = 0; const max = o.max ?? 12;
  const roleId = (x: unknown) => { const r = s(x, 60); return r ? (refs.get(r) ?? r) : undefined; };
  for (const x of list) {
    if (!x || typeof x !== "object") { dropped++; continue; }
    if (ops.length >= max) { dropped++; continue; }
    const id = s(x.id, 80), name = s(x.name, 120), text = s(x.text), tags = Array.isArray(x.tags) ? x.tags.filter((t): t is string => typeof t === "string").map((t) => t.toLowerCase().trim().slice(0, 30)).filter(Boolean).slice(0, 3) : [];
    let op: PatchOp | null = null;
    switch (x.op) {
      case "addRole": { const ref = s(x.ref, 40), title = s(x.title, 120), company = s(x.company, 120); if (!title || !company) break; const rid = `r${Date.now().toString(36)}${(seq++).toString(36)}`; if (ref) refs.set(ref, rid); op = { op: "addRole", id: rid, title, company, location: s(x.location, 120), start: ym(x.start_year, x.start_month), end: x.current === true ? "present" : ym(x.end_year, x.end_month) }; break; }
      case "editRole": if (id) op = { op: "editRole", id, ...(s(x.title, 120) ? { title: s(x.title, 120) } : {}), ...(s(x.company, 120) ? { company: s(x.company, 120) } : {}), ...(s(x.location, 120) !== undefined ? { location: s(x.location, 120) } : {}), ...(ym(x.start_year, x.start_month) ? { start: ym(x.start_year, x.start_month) } : {}), ...(x.current === true ? { end: "present" as const } : ym(x.end_year, x.end_month) ? { end: ym(x.end_year, x.end_month) } : {}), ...(typeof x.own_venture === "boolean" ? { ownVenture: x.own_venture } : {}) }; break;
      case "removeRole": if (id) op = { op: "removeRole", id }; break;
      case "addBullet": { const rid = roleId(x.role_id); if (rid && text) op = { op: "addBullet", roleId: rid, text, tags }; break; }
      case "editBullet": if (id && text) op = { op: "editBullet", id, text, ...(tags.length ? { tags } : {}) }; break;
      case "removeBullet": if (id) op = { op: "removeBullet", id }; break;
      case "addSkill": if (name) op = { op: "addSkill", name: name.slice(0, 60), ...(s(x.group, 40) ? { group: s(x.group, 40) } : {}) }; break;
      case "editSkill": if (name) op = { op: "editSkill", name, ...(s(x.new_name, 60) ? { newName: s(x.new_name, 60) } : {}), ...(s(x.group, 40) ? { group: s(x.group, 40) } : {}) }; break;
      case "removeSkill": if (name) op = { op: "removeSkill", name }; break;
      case "addEducation": if (text) op = { op: "addEducation", text }; break;
      case "editEducation": if (id && text) op = { op: "editEducation", id, text }; break;
      case "removeEducation": if (id) op = { op: "removeFact", kind: "education", id }; break;
      case "addLanguage": { const lv = LEVELS.find((l) => l === x.level); if (name && lv) op = { op: "addLanguage", name, level: lv }; break; }
      case "editLanguage": if (id) op = { op: "editLanguage", id, ...(name ? { name } : {}), ...(LEVELS.find((l) => l === x.level) ? { level: LEVELS.find((l) => l === x.level) } : {}) }; break;
      case "removeLanguage": if (id) op = { op: "removeFact", kind: "language", id }; break;
      case "addCertification": if (name) op = { op: "addCertification", name, ...(s(x.issuer, 120) ? { issuer: s(x.issuer, 120) } : {}), ...(int(x.year) ? { year: int(x.year) } : {}) }; break;
      case "editCertification": if (id) op = { op: "editCertification", id, ...(name ? { name } : {}), ...(s(x.issuer, 120) ? { issuer: s(x.issuer, 120) } : {}), ...(int(x.year) ? { year: int(x.year) } : {}) }; break;
      case "removeCertification": if (id) op = { op: "removeFact", kind: "certification", id }; break;
      case "addProject": if (name && text) op = { op: "addProject", name, text }; break;
      case "editProject": if (id) op = { op: "editProject", id, ...(name ? { name } : {}), ...(text ? { text } : {}) }; break;
      case "removeProject": if (id) op = { op: "removeFact", kind: "project", id }; break;
      default: break; // anything else (setLocked, preferences, a made-up operation) is not an Interviewer operation
    }
    if (op) ops.push(op); else dropped++;
  }
  return { ops, reply: (typeof a.reply === "string" ? a.reply : "").trim().slice(0, 20_000) /* NOT cut to the stored length here: the caller masks the whole reply first, then cuts */, dropped };
}
