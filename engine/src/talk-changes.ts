// Talk: what a proposal changes, as a list the person can read (before and after) and code can apply once. Pure functions, no AI, no files.
//  - `diffFacts(before, after)` turns two versions of a profile into Changes (only FACTS: roles, achievements, skills, studies, languages, certificates, projects, and the CVs they came from).
//  - `applyChanges(profile, changes)` puts those changes onto a profile. Hard facts, preferences, do-not-use items and topic lenses are never touched: they are not part of a Change.
//  - `uiChanges(...)` writes each Change in plain words for the card in the chat.
import type { Meta, Profile2, Role2, Source } from "./profile-v2.ts";
import { enforcePlaceholderRule } from "./profile-v2.ts";

export type FactKind = "role" | "bullet" | "skill" | "education" | "language" | "certification" | "project" | "source";
// A role's snapshot holds its achievements when the role is added or removed (so an undo brings them back); an edit of a role holds only the role's own fields (its achievements are separate Changes).
export type Change = { kind: FactKind; action: "add" | "edit" | "remove"; key: string; roleId?: string; before?: Record<string, any>; after?: Record<string, any>; index?: number; affected?: string[] };
export type UiChange = { action: "add" | "edit" | "remove"; what: string; where: string | null; before: string | null; after: string | null; affected: string[]; from: string | null; needsLook: boolean };

const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));
const canon = (x: unknown): string => JSON.stringify(x, (_k, v) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b))) : v));
const eq = (a: unknown, b: unknown) => canon(a) === canon(b);
const noBullets = (r: Role2) => { const { bullets: _b, ...rest } = clone(r); void _b; return rest; };
const LISTS = ["education", "language", "certification", "project"] as const;
const listKey = { education: "education", language: "languages", certification: "certifications", project: "projects" } as const;

export function diffFacts(before: Profile2, after: Profile2): Change[] {
  const out: Change[] = [];
  const bs = new Set(before.sources.map((s) => s.id));
  for (const s of after.sources) if (!bs.has(s.id)) { const { text: _t, ...rest } = clone(s); void _t; out.push({ kind: "source", action: "add", key: s.id, after: rest }); }
  const br = new Map(before.facts.roles.map((r, i) => [r.id, { r, i }] as const)), ar = new Map(after.facts.roles.map((r) => [r.id, r] as const));
  for (const r of after.facts.roles) {
    const was = br.get(r.id);
    if (!was) { out.push({ kind: "role", action: "add", key: r.id, after: clone(r), affected: r.bullets.map((b) => b.text) }); continue; }
    if (!eq(noBullets(was.r), noBullets(r))) out.push({ kind: "role", action: "edit", key: r.id, before: noBullets(was.r), after: noBullets(r), affected: r.bullets.map((b) => b.text) });
    const bb = new Map(was.r.bullets.map((b, i) => [b.id, { b, i }] as const)), ab = new Set(r.bullets.map((b) => b.id));
    for (const b of r.bullets) { const o = bb.get(b.id); if (!o) out.push({ kind: "bullet", action: "add", key: b.id, roleId: r.id, after: clone(b) }); else if (!eq(o.b, b)) out.push({ kind: "bullet", action: "edit", key: b.id, roleId: r.id, before: clone(o.b), after: clone(b) }); }
    for (const [id, { b, i }] of bb) if (!ab.has(id)) out.push({ kind: "bullet", action: "remove", key: id, roleId: r.id, before: clone(b), index: i });
  }
  for (const [id, { r, i }] of br) if (!ar.has(id)) out.push({ kind: "role", action: "remove", key: id, before: clone(r), index: i, affected: r.bullets.map((b) => b.text) });
  const bsk = new Map(before.facts.skills.map((s, i) => [s.name, { s, i }] as const)), ask = new Set(after.facts.skills.map((s) => s.name));
  for (const s of after.facts.skills) { const o = bsk.get(s.name); if (!o) out.push({ kind: "skill", action: "add", key: s.name, after: clone(s) }); else if (!eq(o.s, s)) out.push({ kind: "skill", action: "edit", key: s.name, before: clone(o.s), after: clone(s) }); }
  for (const [name, { s, i }] of bsk) if (!ask.has(name)) out.push({ kind: "skill", action: "remove", key: name, before: clone(s), index: i });
  for (const kind of LISTS) {
    const bl = before.facts[listKey[kind]] as { id: string }[], al = after.facts[listKey[kind]] as { id: string }[], bm = new Map(bl.map((x, i) => [x.id, { x, i }] as const)), am = new Set(al.map((x) => x.id));
    for (const x of al) { const o = bm.get(x.id); if (!o) out.push({ kind, action: "add", key: x.id, after: clone(x) }); else if (!eq(o.x, x)) out.push({ kind, action: "edit", key: x.id, before: clone(o.x), after: clone(x) }); }
    for (const [id, { x, i }] of bm) if (!am.has(id)) out.push({ kind, action: "remove", key: id, before: clone(x), index: i });
  }
  return out;
}

const at = <T>(list: T[], i: number | undefined, x: T) => list.splice(Math.min(Math.max(0, i ?? list.length), list.length), 0, x);
export type ApplyChanges = { ok: true; profile: Profile2; undo: Change[] } | { ok: false; detail: string };
export function applyChanges(prev: Profile2, changes: Change[], o: { now: string }): ApplyChanges {
  const p = clone(prev), undo: Change[] = [], bad = (detail: string): ApplyChanges => ({ ok: false, detail });
  const accept = (m: Meta | undefined) => { if (m && m.confirmedIn === "conversation" && m.acceptedBy === "user") m.acceptedAt = o.now; };
  const stamp = (x: any) => { accept(x?.meta); for (const b of x?.bullets ?? []) accept(b.meta); return x; };
  for (const c of changes) {
    if (c.kind === "source") { if (c.action === "add" && !p.sources.some((s) => s.id === c.key)) p.sources.push(clone(c.after) as Source); continue; }
    if (c.kind === "role") {
      const i = p.facts.roles.findIndex((r) => r.id === c.key);
      if (c.action === "add") { if (i >= 0) return bad("that job is already in your profile"); p.facts.roles.push(stamp(clone(c.after)) as Role2); undo.unshift({ kind: "role", action: "remove", key: c.key, before: clone(c.after) }); }
      else if (i < 0) return bad("a job in this suggestion is no longer in your profile");
      else if (c.action === "remove") { undo.unshift({ kind: "role", action: "add", key: c.key, after: clone(p.facts.roles[i]), index: i }); p.facts.roles.splice(i, 1); }
      else { const cur = p.facts.roles[i], was = noBullets(cur); undo.unshift({ kind: "role", action: "edit", key: c.key, before: clone(c.after), after: was }); stamp(c.after); p.facts.roles[i] = { ...(clone(c.after) as Role2), bullets: cur.bullets }; }
      continue;
    }
    if (c.kind === "bullet") {
      const r = p.facts.roles.find((x) => x.id === c.roleId); if (!r) return bad("a job in this suggestion is no longer in your profile");
      const i = r.bullets.findIndex((b) => b.id === c.key);
      if (c.action === "add") { if (i >= 0) return bad("that achievement is already there"); r.bullets.push(stamp(clone(c.after)) as never); undo.unshift({ kind: "bullet", action: "remove", key: c.key, roleId: r.id, before: clone(c.after) }); }
      else if (i < 0) return bad("an achievement in this suggestion is no longer in your profile");
      else if (c.action === "remove") { undo.unshift({ kind: "bullet", action: "add", key: c.key, roleId: r.id, after: clone(r.bullets[i]), index: i }); r.bullets.splice(i, 1); }
      else { undo.unshift({ kind: "bullet", action: "edit", key: c.key, roleId: r.id, before: clone(c.after), after: clone(r.bullets[i]) }); r.bullets[i] = stamp(clone(c.after)) as never; }
      continue;
    }
    if (c.kind === "skill") {
      const i = p.facts.skills.findIndex((s) => s.name === c.key);
      if (c.action === "add") { if (i >= 0) return bad("that skill is already there"); p.facts.skills.push(stamp(clone(c.after)) as never); undo.unshift({ kind: "skill", action: "remove", key: c.key, before: clone(c.after) }); }
      else if (i < 0) return bad("a skill in this suggestion is no longer in your profile");
      else if (c.action === "remove") { undo.unshift({ kind: "skill", action: "add", key: c.key, after: clone(p.facts.skills[i]), index: i }); p.facts.skills.splice(i, 1); }
      else { undo.unshift({ kind: "skill", action: "edit", key: c.key, before: clone(c.after), after: clone(p.facts.skills[i]) }); p.facts.skills[i] = stamp(clone(c.after)) as never; }
      continue;
    }
    const list = p.facts[listKey[c.kind]] as { id: string }[], i = list.findIndex((x) => x.id === c.key);
    if (c.action === "add") { if (i >= 0) return bad("that item is already there"); list.push(stamp(clone(c.after)) as never); undo.unshift({ kind: c.kind, action: "remove", key: c.key, before: clone(c.after) }); }
    else if (i < 0) return bad("an item in this suggestion is no longer in your profile");
    else if (c.action === "remove") { undo.unshift({ kind: c.kind, action: "add", key: c.key, after: clone(list[i]), index: i }); list.splice(i, 1); }
    else { undo.unshift({ kind: c.kind, action: "edit", key: c.key, before: clone(c.after), after: clone(list[i]) }); list[i] = stamp(clone(c.after)) as never; }
  }
  // a removal undo puts the item at its old place; adds above were appended, which is where an add belongs
  void at;
  enforcePlaceholderRule(p); // a fact that holds a redaction placeholder is never trusted, whoever proposed it
  return { ok: true, profile: p, undo };
}
// The undo of an applied list of changes puts removed items back in their old place. (applyChanges appends adds; the index on an undo add is honoured here.)
export function applyUndo(prev: Profile2, undo: Change[], o: { now: string }): ApplyChanges {
  const r = applyChanges(prev, undo.map((c) => ({ ...c, index: undefined })), o); if (!r.ok) return r;
  const p = r.profile; // restore the order of what an undo added back
  for (const c of undo) if (c.action === "add" && c.index !== undefined) {
    const move = <T>(list: T[], match: (x: T) => boolean) => { const i = list.findIndex(match); if (i < 0) return; const [x] = list.splice(i, 1); at(list, c.index, x); };
    if (c.kind === "role") move(p.facts.roles, (x) => x.id === c.key); else if (c.kind === "skill") move(p.facts.skills, (x) => x.name === c.key); else if (c.kind === "bullet") { const rr = p.facts.roles.find((x) => x.id === c.roleId); if (rr) move(rr.bullets, (x) => x.id === c.key); } else if (c.kind !== "source") move(p.facts[listKey[c.kind]] as { id: string }[], (x) => x.id === c.key);
  }
  return r;
}

// ---------- the words on the card ----------
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const ym = (d: { y: number; m: number } | "present" | null | undefined) => (d === "present" ? "now" : d ? `${MON[(d.m || 1) - 1]} ${d.y}` : "");
const roleLine = (r: Record<string, any>) => [`${r.title} at ${r.company}`, r.location, [ym(r.start), ym(r.end)].some(Boolean) ? `${ym(r.start) || "?"} – ${ym(r.end) || "?"}` : "", r.ownVenture ? "own venture" : ""].filter(Boolean).join(", ");
const text = (kind: FactKind, x: Record<string, any> | undefined): string | null => {
  if (!x) return null;
  switch (kind) {
    case "role": return roleLine(x); case "bullet": return String(x.text); case "skill": return x.group ? `${x.name} (${x.group})` : String(x.name); case "education": return String(x.text);
    case "language": return `${x.name}, ${x.level}`; case "certification": return [x.name, x.issuer, x.year].filter(Boolean).join(", "); case "project": return `${x.name}: ${x.text}`; default: return String(x.label ?? "");
  }
};
const WHAT: Record<FactKind, string> = { role: "Job", bullet: "Achievement", skill: "Skill", education: "Study", language: "Language", certification: "Certificate", project: "Project", source: "CV" };
export function uiChanges(changes: Change[], base: Profile2, labelOf: (sourceId: string) => string = (s) => s): UiChange[] {
  const roleName = (id?: string, extra?: Profile2) => { const r = base.facts.roles.find((x) => x.id === id) ?? extra?.facts.roles.find((x) => x.id === id); return r ? `${r.title} at ${r.company}` : null; };
  const added = new Map<string, string>(); for (const c of changes) if (c.kind === "role" && c.after) added.set(c.key, `${c.after.title} at ${c.after.company}`);
  return changes.filter((c) => c.kind !== "source").map((c) => {
    const snap = c.after ?? c.before, m = snap?.meta as Meta | undefined, src = m?.sourceId ? labelOf(m.sourceId) : null;
    return { action: c.action, what: WHAT[c.kind], where: c.kind === "bullet" ? (added.get(c.roleId ?? "") ?? roleName(c.roleId)) : null, before: text(c.kind, c.before), after: text(c.kind, c.after), affected: c.kind === "role" ? (c.affected ?? []) : [],
      from: src ? `${src}${m?.section ? `, ${m.section}` : ""}` : m?.origin === "said" ? "what you said" : null, needsLook: !!c.after && !!m && m.trust === "review" };
  });
}
