// Round 9: every prompt field and every pre-prompt shortening masks the WHOLE value first and cuts after (a saved link straddling a cap leaves no prefix).
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";
import { analystPrompt, checkerPrompt, checkerTextPrompt, coachPrompt, importerPrompt, writerPrompt } from "../src/agents/prompts.ts";
import { compileMasker } from "../src/persona.ts";
import { profileToPersona } from "../src/profile.ts";
import { verifyChecker } from "../src/pipeline.ts";
import { maskThenCap, oneLine } from "../src/checks.ts";
const dir = path.dirname(fileURLToPath(import.meta.url)), skillsDir = path.join(dir, "..", "skills");
let failures = 0; const ok = (n: string, c: boolean) => { if (!c) failures++; console.log((c ? "PASS " : "FAIL ") + n); };
const priya = JSON.parse(readFileSync(path.join(dir, "fixtures", "profile-priya.json"), "utf8")), ctx0 = profileToPersona(priya, new Date());
const LONG = "https://straddle.example.org/" + "q".repeat(900), M = compileMasker([{ website: LONG }]), mask = (t: string) => M.mask(t, { context: true });
const filler = (n: number) => "lorem ipsum dolor sit amet ".repeat(Math.ceil(n / 27)).slice(0, n);
const around = (at: number, tail = 2000) => filler(at) + " " + LONG + " " + filler(tail); // the saved link starts at `at`: it straddles a cut placed inside it
const clean = (t: string) => !/straddle\.example|qqqqqqqq/.test(t);
const CAP = 60_000, inside = around(CAP - 400); // straddles the 60,000 block cap
ok("setup: the text really straddles the cap", inside.indexOf(LONG) < CAP && inside.indexOf(LONG) + LONG.length > CAP);
ok("maskThenCap: the whole value is masked before the cut", clean(maskThenCap(inside, CAP, mask)) && maskThenCap(inside, CAP, mask).includes("[link]") && !clean(inside.slice(0, CAP)));
ok("oneLine masks before it shortens", clean(oneLine(filler(150) + " " + LONG, 190, mask)) && !clean(oneLine(filler(150) + " " + LONG, 190)));
const rewrites = [{ id: "b1", original: filler(100) + " " + LONG, reworded: LONG + " " + filler(50) }];
const specs = {
  importer: await importerPrompt({ skillsDir, cvText: inside, mask }),
  analyst: await analystPrompt({ skillsDir, ctx: ctx0, adText: inside, mask }),
  writerAd: await writerPrompt({ skillsDir, ctx: ctx0, profile: priya, adText: inside, analysisJson: "{}", focus: null, mask }),
  writerAnalysis: await writerPrompt({ skillsDir, ctx: ctx0, profile: priya, adText: "x", analysisJson: inside, focus: null, mask }),
  writerRetry: await writerPrompt({ skillsDir, ctx: ctx0, profile: priya, adText: "x", analysisJson: "{}", focus: null, problemsJson: inside, mask }),
  checkerSummary: await checkerPrompt({ skillsDir, ctx: ctx0, summary: inside, cvText: "cv", mask }),
  checkerCv: await checkerPrompt({ skillsDir, ctx: ctx0, summary: "s", cvText: inside, mask }),
  checkerRewrites: await checkerPrompt({ skillsDir, ctx: ctx0, summary: "s", cvText: "cv", rewrites: [{ id: "b1", original: inside, reworded: inside }], mask }),
  checkerText: await checkerTextPrompt({ skillsDir, ctx: ctx0, text: inside, mask }),
  coachTeam: await coachPrompt({ skillsDir, mode: "cover-note", ctx: ctx0, tone: "friendly", teamJson: inside, adText: "ad", mask }),
  coachAd: await coachPrompt({ skillsDir, mode: "cover-note", ctx: ctx0, tone: "friendly", teamJson: "{}", adText: inside, mask }),
  coachRetry: await coachPrompt({ skillsDir, mode: "cover-note", ctx: ctx0, tone: "friendly", teamJson: "{}", adText: "ad", problemsJson: inside, mask }),
  coachStories: await coachPrompt({ skillsDir, mode: "interview-prep", ctx: { ...ctx0, stories: inside }, tone: "friendly", teamJson: "{}", adText: "ad", mask }),
  coachBrief: await coachPrompt({ skillsDir, mode: "company-brief", ctx: ctx0, tone: "friendly", teamJson: "{}", adText: inside, mask }),
  coachReply: await coachPrompt({ skillsDir, mode: "verdict" as never, ctx: ctx0, tone: "friendly", teamJson: inside, mask }).catch(() => null),
};
for (const [k, s] of Object.entries(specs)) if (s) ok(`prompt field "${k}": a saved link straddling the 60,000 cap leaves no part of itself in the prompt`, clean(s.prompt) && s.prompt.includes("[link]"));
{ const noMask = await analystPrompt({ skillsDir, ctx: ctx0, adText: inside }); ok("control: an unmasked prompt keeps the prefix of the straddling link", !clean(noMask.prompt)); }
const claim = filler(100) + " " + LONG, ch = { claims: [{ claim, supported: false, problem: filler(200) + " " + LONG }, { claim: "ok", supported: true, evidence_quote: "nothing" }, { claim: "z", supported: true, evidence_quote: "n" }], rule_breaks: [filler(150) + " " + LONG], rewrite_checks: [{ id: "b1", supported: false, problem: filler(240) + " " + LONG }] };
const v = verifyChecker(ch, "profile text", "", ["b1"], mask), v0 = verifyChecker(ch, "profile text", "", ["b1"]);
ok("verifyChecker: claims, problems, rule breaks and reword problems are masked whole BEFORE they are shortened (they go back into the next prompt)", v.problems.length >= 3 && clean(v.problems.join("\n")) && !clean(v0.problems.join("\n")));
{ // round 10: notes composed from a requirement that ENDS in the saved name are masked whole before the 60-character cut, and notes already stored cut ("Rhea E") are rebuilt on read
  const { checkAnalysis, writeTeam, remaskNotes } = await import("../src/pipeline.ts"), { mkdtempSync, writeFileSync, readFileSync: rf } = await import("node:fs"), os = await import("node:os");
  const NAME = "Rhea Exampleperson", nm = compileMasker([{ name: NAME }]), mk = (t: string) => nm.mask(t, { context: true });
  const reqText = "Fluent in the retail analytics tooling used by " + NAME.padStart(0), reqLong = ("x".repeat(60 - 6 - 1) + " " + NAME), frag = oneLine(reqLong, 60);
  ok("setup: the 60-character cut lands inside the name", frag.endsWith("Rhea E") && reqText.length > 0);
  const a = { requirements: [{ text: reqLong, priority: "must", rating: "strong", evidence_quote: "not in the profile at all", note: "" }], constraint_checks: [], fit_percent: 50 };
  const fresh = checkAnalysis(JSON.parse(JSON.stringify(a)), ctx0, priya.rules, "", mk).notes.join("\n");
  ok("checkAnalysis: the note is built from the masked whole requirement, so no name fragment is left", !/Rhea|Exampleperson/.test(fresh) && fresh.includes("[name]") && /evidence quote is not in the profile/.test(fresh));
  const old = checkAnalysis(JSON.parse(JSON.stringify(a)), ctx0, priya.rules, "").notes; // what an earlier version stored: cut before masking
  ok("control: the old note holds the fragment", /Rhea E/.test(old.join("")));
  const dir2 = mkdtempSync(path.join(os.tmpdir(), "cvapp-notes-")); writeFileSync(path.join(dir2, "analysis.json"), JSON.stringify({ ...a, code_notes: old, company: "Acme", role: "Exec" }));
  await writeTeam(dir2, {}, mk); const team = rf(path.join(dir2, "team.json"), "utf8");
  ok("resumed job: team.json (the Coach's input) rebuilt from the saved Analyst step holds no part of the name, and keeps the note", !/Rhea|Exampleperson/.test(team) && /evidence quote is not in the profile/.test(team));
  const orphan = remaskNotes(['"Rhea E": something'], [], mk)[0]; ok("a note whose requirement cannot be found loses its quoted part", !/Rhea/.test(orphan) && /something/.test(orphan));
}
console.log(failures === 0 ? "\nall mask-then-cap tests passed" : `\n${failures} FAILED`); process.exit(failures === 0 ? 0 : 1);
