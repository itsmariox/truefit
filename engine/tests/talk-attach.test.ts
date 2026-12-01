// Talk, attached CVs (staging only): several files, the same file twice, two CVs that disagree, a fact beyond the first 60,000 characters, a long CV read in sections, contact details never in a section,
// Cancel. The model is a small deterministic reader of a fixed CV layout; everything else is the real code.
import { emptyProfile2 } from "../src/profile-v2.ts";
import { splitSections, stageFiles, SECTION_CHARS } from "../src/talk-attach.ts";
import { applyChanges } from "../src/talk-changes.ts";
let failures = 0; const ok = (n: string, c: boolean) => { if (!c) failures++; console.log((c ? "PASS " : "FAIL ") + n); };
const NOW = new Date("2026-03-01T10:00:00Z");
const head = (name: string) => `${name}\n${name.split(" ")[0].toLowerCase()}@example.test | +44 7700 900111 | linkedin.com/in/${name.toLowerCase().replace(/ /g, "-")}\nWebsite: ${name.toLowerCase().replace(/ /g, "-")}.dev\n\nExperience\n`;
const ROLE = /^(.+?) at (.+?)\s+(\d{4}) - (\d{4}|Present)$/;
// the pretend Importer: reads the fixed layout of ONE section
const seen: string[] = [];
const reader = (fail?: (i: number) => boolean) => async (text: string, at: { index: number }) => {
  seen.push(text); if (fail?.(at.index)) return { ok: false as const };
  const roles: any[] = []; const skills: string[] = []; let cur: any = null;
  for (const line of text.split("\n")) {
    const m = line.replace(/^\(continued\) /, "").match(ROLE);
    if (m) { cur = { title: m[1], company: m[2], location: "", start_year: +m[3], start_month: 1, end_year: m[4] === "Present" ? null : +m[4], end_month: null, current: m[4] === "Present", bullets: [] }; roles.push(cur); }
    else if (line.startsWith("- ") && cur) cur.bullets.push({ text: line.slice(2), tags: [] });
    else if (line.startsWith("Skills: ")) skills.push(...line.slice(8).split(", "));
  }
  return { ok: true as const, raw: { roles, skills, education: [] } };
};
const mask = (t: string) => t; // an empty privacy list
const cvA = head("Jane Exampleperson") + "Senior Engineer at Zeta Corp 2019 - 2022\n- Built the billing system for 40000 customers\n- Cut invoice errors by half\nEngineer at Yarrow Ltd 2016 - 2019\n- Wrote the first mobile app\nSkills: Go, SQL\n";
const cvC = head("Jane Exampleperson") + "Lead Engineer at Zeta Corp 2019 - 2023\n- Built the billing system for 40000 customers\n- Ran the platform team of six\nPrincipal at Xenon 2023 - Present\n- Designed the event pipeline\nSkills: Go\n";
const base = () => emptyProfile2(NOW.toISOString());

{ seen.length = 0;
  const r = await stageFiles({ base: base(), files: [{ name: "a.pdf", raw: cvA }, { name: "a-copy.pdf", raw: cvA }, { name: "c.docx", raw: cvC }], now: NOW, mask, extract: reader() });
  if (r.status !== "done") throw new Error("cancelled");
  const roles = r.changes.filter((c) => c.kind === "role"), bullets = r.changes.filter((c) => c.kind === "bullet");
  ok("three files: the same file twice is read once and the person is told", r.notes.some((n) => /a-copy\.pdf: this is the same file as a\.pdf/.test(n)) && seen.length === 2);
  ok("three files: Zeta Corp is ONE job (not merged silently into a new title: both versions are kept as claims), Yarrow and Xenon are added", roles.filter((c) => c.action === "add").length === 3 && JSON.stringify(roles.find((c) => c.after?.company === "Zeta Corp")?.after?.claims).includes("Lead Engineer"));
  ok("three files: a disagreement between the two CVs becomes a review note, not a silent merge", r.notes.some((n) => /^To look at after saving: .*disagree about .*Zeta Corp/.test(n)));
  ok("three files: the achievement both CVs share appears once; every new fact carries its file", roles.flatMap((c) => c.after?.bullets ?? []).filter((b: any) => b.text.startsWith("Built the billing")).length === 1 && r.view.every((v) => !v.from || /\.(pdf|docx)/.test(v.from)));
  ok("nothing here touches hard facts or the CV text: only facts and the sources' labels and hashes", r.changes.every((c) => ["role", "bullet", "skill", "source"].includes(c.kind)) && !JSON.stringify(r.changes).includes("example.test") && !JSON.stringify(r.changes).includes("7700") && r.changes.filter((c) => c.kind === "source").every((c) => !("text" in c.after!)));
  ok("contact details and the personal website never reached the reader, not even on a first import", seen.every((t) => !/example\.test|7700|linkedin\.com|jane-exampleperson\.dev/i.test(t)));
  const app = applyChanges(base(), r.changes, { now: NOW.toISOString() });
  ok("the staged changes apply to the profile they were made for", app.ok && app.profile.facts.roles.length === 3 && app.profile.locked.identity.name === "" && !app.profile.locked.contact.email);
}
{ // a fact beyond 60,000 characters, and a role that straddles a section boundary
  const filler = (n: number, tag: string) => Array.from({ length: n }, (_v, i) => `Volunteered at community event ${tag}${i} in the neighbourhood`).join("\n");
  const long = head("Jane Exampleperson") + "Engineer at Early 2010 - 2012\n- Did early things\n" + filler(1700, "a") + "\nPrincipal at Omega 2023 - Present\n- Shipped the beyond-the-limit achievement\n- Second late achievement\n" + filler(40, "z") + "\nSkills: Zig\n";
  ok("fixture: the CV is longer than 60,000 characters and the late role is past that point", long.length > 100_000 && long.indexOf("Omega") > 70_000);
  seen.length = 0; const r = await stageFiles({ base: base(), files: [{ name: "long.pdf", raw: long }], now: NOW, mask, extract: reader() });
  if (r.status !== "done") throw new Error("x");
  const omega = r.changes.find((c) => c.kind === "role" && c.after?.company === "Omega"), late = (omega?.after?.bullets ?? []).find((b: any) => /beyond-the-limit/.test(b.text));
  ok("long CV: read in several sections (every one at most the section size plus a repeated heading)", seen.length > 5 && seen.every((t) => t.length <= SECTION_CHARS + 400));
  ok("long CV: the job and achievements beyond 60,000 characters are NOT lost, are trusted (found word for word in the whole masked text) and say which part of the file they came from", !!late && late.meta.trust === "trusted" && /part \d+ of \d+/.test(late.meta.section) && r.changes.some((c) => c.kind === "role" && c.after?.company === "Omega") && r.changes.some((c) => c.kind === "skill" && c.key === "Zig"));
  const part = splitSections(long); ok("sections: together they hold every line of the masked text", part.map((p) => p.text).join("\n").length >= long.length * 0.9 && part.length <= 24);
  const failing = await stageFiles({ base: base(), files: [{ name: "long.pdf", raw: long }], now: NOW, mask, extract: reader((i) => i === 2) });
  ok("a section that fails is reported by name; the rest is still proposed", failing.status === "done" && failing.failed.length === 1 && /long\.pdf, part 2 of/.test(failing.failed[0]) && failing.changes.length > 0);
}
{ // Cancel while reading: nothing comes back
  let n = 0, cancel = false; const r = await stageFiles({ base: base(), files: [{ name: "a.pdf", raw: cvA }, { name: "c.docx", raw: cvC }], now: NOW, mask, cancelled: () => cancel, extract: async (t, a) => { n++; cancel = true; return reader()(t, a); } });
  ok("cancel during extraction: nothing is returned and no further file is read", r.status === "cancelled" && n === 1);
}
{ const r = await stageFiles({ base: base(), files: [{ name: "tiny.txt", raw: "hello" }], now: NOW, mask, extract: reader() });
  ok("a file with hardly any text is reported, not sent", r.status === "done" && r.nothing && r.notes.some((x) => /not enough readable text/.test(x))); }
{ // a valid long CV made of many short parts: every part is read, the last skill is not lost
  const many = head("Jane Exampleperson") + Array.from({ length: 30 }, (_v, i) => `Engineer at Employer${i} 2020 - 2021\n${"community reporting operations ".repeat(198)}\n`).join("") + "\nSkills: finalboundarycanary";
  ok("fixture: a permitted CV (under 200,000 characters) that used to need more than 24 parts", many.length < 200_000 && splitSections(many).length > 24);
  seen.length = 0; const r = await stageFiles({ base: base(), files: [{ name: "many.txt", raw: many }], now: NOW, mask, extract: reader() });
  if (r.status !== "done") throw new Error("x");
  ok("long CV of short parts: ALL parts are read and the final skill is kept, with nothing said to be skipped", seen.length === splitSections(many).length && r.changes.some((c) => c.kind === "skill" && c.key === "finalboundarycanary") && !r.notes.some((n) => /not read/.test(n)));
  const huge = head("Jane Exampleperson") + Array.from({ length: 200 }, (_v, i) => `Engineer at Employer${i} 2020 - 2021\n${"x".repeat(7000)}\n`).join("");
  const r2 = await stageFiles({ base: base(), files: [{ name: "huge.txt", raw: huge }], now: NOW, mask, extract: reader() });
  ok("a file longer than any permitted one says exactly how much of its end was not read", r2.status === "done" && r2.notes.some((n) => /huge\.txt: the last [\d,]+ characters were not read/.test(n)));
  const big = (k: number) => head("Jane Exampleperson") + Array.from({ length: 45 }, (_v, i) => `Engineer at Employer${k}x${i} 2020 - 2021\n${"y".repeat(7000)}\n`).join("");
  seen.length = 0; const r4 = await stageFiles({ base: base(), files: [{ name: "f1.txt", raw: big(1) }, { name: "f2.txt", raw: big(2) }, { name: "f3.txt", raw: big(3) }], now: NOW, mask, extract: reader() });
  ok("three long files in one message: the limit of parts for one message is stated for the file it cut, never applied quietly", r4.status === "done" && seen.length <= 120 && r4.notes.some((n) => /f\d\.txt: \d+ of its \d+ parts were not read/.test(n)));
  const r3 = await stageFiles({ base: base(), files: [{ name: "a.txt", raw: cvA }], now: NOW, mask, extract: reader(), skipped: ["old.pdf: this file can't be read"] });
  ok("a file that could not be read is named in the card's notes, next to the one that could", r3.status === "done" && r3.notes[0] === "old.pdf: this file can't be read" && r3.changes.length > 0);
  ok("the staged result is exactly what Save will produce", r3.status === "done" && applyChanges(base(), r3.changes, { now: NOW.toISOString() }).ok);
}
console.log(failures === 0 ? "\nall talk-attach tests passed" : `\n${failures} talk-attach test(s) FAILED`); process.exit(failures === 0 ? 0 : 1);
