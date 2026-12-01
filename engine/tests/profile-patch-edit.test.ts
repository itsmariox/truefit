// applyPatch, the new operations: edit for every kind of fact, a recorded undo for every removal (a role comes back WITH its achievements, same ids and provenance), the revision a proposal is bound to, and
// the rule that an agent can never use the code-only restore operations.
import { emptyProfile2, type Profile2 } from "../src/profile-v2.ts";
import { applyPatch, profileRevision, type PatchOp } from "../src/profile-patch.ts";
let failures = 0; const ok = (n: string, c: boolean) => { if (!c) failures++; console.log((c ? "PASS " : "FAIL ") + n); };
const T = "2026-01-01T00:00:00.000Z", T1 = "2026-02-02T00:00:00.000Z", C = { quote: "I changed it", at: T1 };
const m = { origin: "typed" as const, trust: "trusted" as const, addedAt: T };
const base = (): Profile2 => { const p = emptyProfile2(T); p.locked.identity = { name: "Sam Example", city: "Leeds", country: "UK" };
  p.facts.roles = [
    { id: "r1", title: "Executive", company: "Acme", location: "Leeds", start: { y: 2020, m: 1 }, end: "present", bullets: [{ id: "b1", text: "Grew the list by 40%", tags: ["growth"], meta: m }, { id: "b2", text: "Ran the weekly report", tags: [], meta: { origin: "cv", trust: "review", addedAt: T, sourceId: undefined } }], meta: m },
    { id: "r2", title: "Assistant", company: "Brightside", location: "York", start: { y: 2017, m: 1 }, end: { y: 2019, m: 12 }, bullets: [], meta: m }];
  p.facts.skills = [{ name: "SQL", group: "Data", meta: m }, { name: "Excel", meta: m }];
  p.facts.education = [{ id: "e1", text: "BA Business, Leeds, 2016", meta: m }];
  p.facts.languages = [{ id: "l1", name: "Spanish", level: "fluent", meta: m }];
  p.facts.certifications = [{ id: "c1", name: "Analytics", issuer: "Body", year: 2022, meta: m }];
  p.facts.projects = [{ id: "j1", name: "Newsletter", text: "Rebuilt it", tags: [], meta: m }]; return p; };
const run = (ops: PatchOp[], actor: "user" | "interviewer" = "interviewer", p = base()) => applyPatch(p, ops, actor, { now: T1, confirmation: actor === "interviewer" ? C : undefined });
const undone = (b: Profile2, ops: PatchOp[]) => { const r = run(ops, "interviewer", b); if (!r.ok) return null; const u = applyPatch(r.profile, r.undo, "user", { now: T1 }); return { r, u }; };
const canon = (x: unknown): string => JSON.stringify(x, (_k, v) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b))) : v));
const same = (a: Profile2, b: Profile2) => canon(a.facts) === canon(b.facts);

const EDITS: [string, PatchOp, (p: Profile2) => boolean][] = [
  ["editRole: title, company, place, dates and own venture", { op: "editRole", id: "r1", title: "Head of Growth", location: "London", end: { y: 2024, m: 5 }, ownVenture: true }, (p) => p.facts.roles[0].title === "Head of Growth" && p.facts.roles[0].location === "London" && p.facts.roles[0].ownVenture === true && p.facts.roles[0].bullets.length === 2],
  ["editBullet: text and the topic tags", { op: "editBullet", id: "b1", text: "Grew the list by 45%", tags: ["Growth", "email"] }, (p) => p.facts.roles[0].bullets[0].text === "Grew the list by 45%" && p.facts.roles[0].bullets[0].tags.join() === "growth,email"],
  ["editSkill: rename and regroup", { op: "editSkill", name: "SQL", newName: "PostgreSQL", group: "Databases" }, (p) => p.facts.skills[0].name === "PostgreSQL" && p.facts.skills[0].group === "Databases"],
  ["editEducation", { op: "editEducation", id: "e1", text: "BA Business, Leeds, 2017" }, (p) => p.facts.education[0].text.endsWith("2017")],
  ["editLanguage: level", { op: "editLanguage", id: "l1", level: "native" }, (p) => p.facts.languages[0].level === "native"],
  ["editCertification: issuer and year", { op: "editCertification", id: "c1", issuer: "Other body", year: 2023 }, (p) => p.facts.certifications[0].issuer === "Other body" && p.facts.certifications[0].year === 2023],
  ["editProject: text", { op: "editProject", id: "j1", text: "Rebuilt it twice" }, (p) => p.facts.projects[0].text === "Rebuilt it twice"],
];
for (const [name, op, check] of EDITS) {
  const b = base(), x = undone(b, [op]);
  ok(`edit: ${name}`, !!x && x.r.ok && check(x.r.profile));
  ok(`edit undo: ${name} comes back exactly as it was`, !!x && !!x.u && x.u.ok && same(x.u.profile, b));
  const nf = run([{ ...op, ...("id" in op ? { id: "nope" } : { name: "nope" }) } as PatchOp]);
  ok(`edit refused: ${name} on something that does not exist`, !nf.ok && nf.reason === "not_found");
}
{ const r = run([{ op: "editBullet", id: "b1", text: "Grew the list by 45%" }], "interviewer"); ok("edit: provenance — said, trusted with the quote, because the user said yes", r.ok && r.profile.facts.roles[0].bullets[0].meta.origin === "said" && r.profile.facts.roles[0].bullets[0].meta.quote === C.quote);
  const r2 = applyPatch(base(), [{ op: "editRole", id: "r1", title: "Head" }], "interviewer", { now: T1 }); ok("edit: without the yes the edited role goes to review", r2.ok && r2.profile.facts.roles[0].meta.trust === "review"); }
ok("edit refused: empty role title, an impossible month, a duplicate role, a contact detail in a project", !run([{ op: "editRole", id: "r1", title: " " }]).ok && !run([{ op: "editRole", id: "r1", start: { y: 2020, m: 14 } }]).ok && !run([{ op: "editRole", id: "r1", title: "Assistant", company: "Brightside" }]).ok && !run([{ op: "editProject", id: "j1", text: "mail me@example.org" }]).ok);

// every removal records an undo that restores ids, provenance and children
{ const b = base(), x = undone(b, [{ op: "removeRole", id: "r1" }]);
  ok("remove role: its two achievements go with it", !!x && x.r.ok && x.r.profile.facts.roles.length === 1 && x.r.profile.facts.roles[0].id === "r2");
  ok("undo of a role removal: the role is back in the same place with the SAME ids, provenance and both achievements", !!x && !!x.u && x.u.ok && same(x.u.profile, b) && x.u.profile.facts.roles[0].bullets[1].id === "b2" && x.u.profile.facts.roles[0].bullets[1].meta.trust === "review"); }
for (const [name, op] of [["bullet", { op: "removeBullet", id: "b1" }], ["skill", { op: "removeSkill", name: "SQL" }], ["education", { op: "removeFact", kind: "education", id: "e1" }], ["language", { op: "removeFact", kind: "language", id: "l1" }], ["certificate", { op: "removeFact", kind: "certification", id: "c1" }], ["project", { op: "removeFact", kind: "project", id: "j1" }]] as [string, PatchOp][]) {
  const b = base(), x = undone(b, [op]);
  ok(`remove ${name}: gone, and the undo restores it in the same place with the same provenance`, !!x && x.r.ok && !same(x.r.profile, b) && !!x.u && x.u.ok && same(x.u.profile, b));
}
{ const b = base(), x = undone(b, [{ op: "removeBullet", id: "b1" }, { op: "removeSkill", name: "SQL" }, { op: "removeRole", id: "r2" }, { op: "editRole", id: "r1", title: "Boss" }]);
  ok("several operations undo together, in the right order", !!x && x.r.ok && !!x.u && x.u.ok && same(x.u.profile, b)); }
ok("removal still needs the user's yes from the interviewer", !applyPatch(base(), [{ op: "removeRole", id: "r1" }], "interviewer", { now: T1 }).ok);

// the revision a proposal is bound to
{ const b = base(), rev = profileRevision(b);
  ok("revision: the same facts give the same revision; a hard fact, a preference or a dismissed card does not change it", profileRevision(base()) === rev && (() => { const q = base(); q.locked.identity.city = "York"; q.preferences.location.current = "York"; q.review.dismissed.push("x"); q.log.push({ at: T, actor: "user", summary: "x" }); return profileRevision(q) === rev; })());
  const edited = base(); edited.facts.skills[0].name = "SQL Server";
  const stale = applyPatch(edited, [{ op: "addSkill", name: "Go" }], "interviewer", { now: T1, expectRevision: rev });
  ok("stale: a proposal made before a form edit is refused with a clear message and changes nothing", !stale.ok && stale.reason === "stale" && /changed after this was suggested/.test(stale.detail));
  ok("fresh: the same patch against the unchanged profile applies", applyPatch(b, [{ op: "addSkill", name: "Go" }], "interviewer", { now: T1, expectRevision: rev }).ok); }
// code-only operations
for (const op of [{ op: "restoreRole", role: base().facts.roles[0], index: 0 }, { op: "replaceFact", kind: "skill", fact: { name: "SQL", meta: m } }, { op: "restoreSkill", skill: { name: "Go", meta: m }, index: 0 }] as PatchOp[]) {
  const r = applyPatch(base(), [op], "interviewer", { now: T1, confirmation: C }), r2 = applyPatch(base(), [op], "import", { now: T1 });
  ok(`agents cannot use the code-only ${op.op} operation`, !r.ok && !r2.ok);
}
console.log(failures === 0 ? "\nall profile-patch-edit tests passed" : `\n${failures} profile-patch-edit test(s) FAILED`); process.exit(failures === 0 ? 0 : 1);
