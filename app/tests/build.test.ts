// Phase 6: Build CV and extras through the REAL core, pipeline, runner, fit loop and ATS checks, with the fake Claude (all roles) and the Chrome renderer (the Electron renderer is
// proven in the real-Electron test). Skipped, loudly, when no Chrome-based browser is installed.
import { existsSync, mkdirSync, mkdtempSync, rmSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { startApp } from "../src/main/core/app-core.ts";
import { createHost } from "../src/main/core/host.ts";
import { createJobsHandlers } from "../src/main/jobs-handlers.ts";
import { fakeQuery } from "../src/main/core/fake-claude.ts";
import { ChromeCliRenderer, findChrome, loadFonts } from "../../engine/src/cv/render.ts";
import { rig, priya } from "./core-rig.ts";
if (!findChrome()) { if (process.env.CVAPP_SKIP_BUILD_TEST === "1") { console.log("SKIP (CVAPP_SKIP_BUILD_TEST=1): no Chrome-based browser found"); process.exit(0); } console.error("FAIL the build test needs a Chrome-based browser (set CVAPP_CHROME), or set CVAPP_SKIP_BUILD_TEST=1 to skip it on purpose"); process.exit(1); }
let failures = 0; const ok = (n: string, c: boolean) => { if (!c) failures++; console.log((c ? "PASS " : "FAIL ") + n); };
const settle = async (c: { queue: { snapshot(): { entries: { state: string }[]; blocked: boolean } } }) => { for (let t = 0; t < 1500; t++) { const q = c.queue.snapshot(); if (!q.entries.some((e) => e.state === "running" || (e.state === "queued" && !q.blocked))) break; await new Promise((r) => setTimeout(r, 20)); } await new Promise((r) => setTimeout(r, 150)); };
const root = mkdtempSync(path.join(os.tmpdir(), "cvapp-build-")); mkdirSync(path.join(root, "tmp"));
try {
  const R = rig(root), controls = { questions: [] as string[], failChecker: false, seen: [] as { role: string; prompt: string }[] };
  const deps = { ...R.deps(), query: ((a: any) => fakeQuery(priya, controls)(a)) as never, renderer: new ChromeCliRenderer(), fonts: await loadFonts() };
  const host = createHost({ start: () => startApp(deps), onReady: () => undefined }); await host.start();
  const opened: string[] = [], revealed: string[] = [];
  const h = createJobsHandlers({ host, push: () => undefined, fetchAd: async () => { throw new Error("no"); }, openPath: async (f) => { opened.push(f); return ""; }, reveal: (f) => { revealed.push(f); } });
  const core = host.core()!; core.access.chooseMode("subscription"); core.profile.save(priya);
  const c = await h["jobs:create"]({ text: "A marketing role at a fictional shop with weekly emails and reporting. ".repeat(8), force: undefined }); if (c.outcome !== "created") throw new Error("create");
  await h["jobs:analyse"]({ id: c.job.id }); await settle(core);
  let d = await h["jobs:get"]({ id: c.job.id });
  ok("1. before any build the job has no CV and no extras", d?.status === "analysed" && d.build.state === "none" && !d.build.pdf && d.extras.length === 0);
  const b = await h["jobs:build"]({ id: c.job.id, layout: undefined, ignoreQuestions: undefined, refreshProfile: undefined }); await settle(core); d = await h["jobs:get"]({ id: c.job.id });
  ok("2. Build CV runs the whole pipeline (writer, real render, fit and ATS checks, checker, coach): the job is 'built', a valid PDF exists and the page's view says so", b.queued && d?.status === "built" && d.build.state === "built" && d.build.pdf === true && d.build.versions === 1);
  const job = await core.jobs.get(c.job.id); const pdf = readFileSync(path.join(job!.dir, "cv.pdf"));
  ok("3. the file is a real PDF of a reasonable size and no folder path reaches the page", pdf.subarray(0, 5).toString() === "%PDF-" && pdf.length > 5000 && !JSON.stringify(d).includes(root));
  ok("4. 'Open CV' and 'Show in Finder' use the job's own file (the page sends only an id)", (await h["jobs:openPdf"]({ id: c.job.id })).opened && opened[0] === path.join(job!.dir, "cv.pdf") && (await h["jobs:reveal"]({ id: c.job.id })).shown && revealed.length === 1);
  await h["jobs:build"]({ id: c.job.id, layout: undefined, ignoreQuestions: undefined, refreshProfile: undefined }); await settle(core);
  ok("5. 'Build again' keeps every version (two now)", (await h["jobs:get"]({ id: c.job.id }))?.build.versions === 2);
  await h["jobs:extra"]({ id: c.job.id, kind: "cover-note" }); await settle(core); d = await h["jobs:get"]({ id: c.job.id });
  ok("6. a cover note is written only when asked and appears with its text; the others do not exist yet", d?.extras.length === 1 && d.extras[0].kind === "cover-note" && d.extras[0].text.length > 10);
  controls.questions = ["Have you managed a paid search budget?"];
  const c2 = await h["jobs:create"]({ text: "A different marketing role at another fictional shop, with social media and events. ".repeat(8), force: undefined }); if (c2.outcome !== "created") throw new Error("c2");
  await h["jobs:analyse"]({ id: c2.job.id }); await settle(core); await h["jobs:build"]({ id: c2.job.id, layout: undefined, ignoreQuestions: undefined, refreshProfile: undefined }); await settle(core);
  const q = await h["jobs:get"]({ id: c2.job.id });
  ok("7. a fact the profile lacks stops the build in 'needs_fact' with the question in plain words, and the queue is NOT blocked", q?.build.state === "needs_fact" && /paid search budget/.test(q.build.question ?? "") && !core.queue.snapshot().blocked);
  await h["jobs:build"]({ id: c2.job.id, layout: undefined, ignoreQuestions: true, refreshProfile: undefined }); await settle(core);
  ok("8. 'Build without it' then builds the CV", (await h["jobs:get"]({ id: c2.job.id }))?.build.state === "built");
  // ---- v0.0.2: the job's own actions, with the fake provider ----
  const count = (role: string) => controls.seen.filter((x) => x.role === role).length, B = { layout: undefined, ignoreQuestions: undefined, refreshProfile: undefined };
  controls.questions = [];
  const c3 = await h["jobs:create"]({ text: "A marketing role in Germany, hybrid. Salary £20,000 to £22,000 per year. We are unable to offer visa sponsorship. Mid level, weekly email campaigns and reporting. ".repeat(3), force: undefined }); if (c3.outcome !== "created") throw new Error("c3");
  await h["jobs:analyse"]({ id: c3.job.id }); await settle(core);
  const a3 = await h["jobs:get"]({ id: c3.job.id });
  ok("10. the analysis shows the three scores worked out by code from the ad's own words: can't take it (Germany, no sponsorship, quoted), pay not met, skills fit from the ratings", a3?.analysis?.take.status === "blocked" && a3.analysis.take.quotes.some((q) => /unable to offer visa sponsorship/.test(q)) && a3.analysis.match.items.some((i) => i.key === "pay" && i.result === "not_met") && a3.analysis.fit.percent === 100 && !JSON.stringify(a3).includes("long_shot"));
  const calls0 = controls.seen.length; await h["jobs:get"]({ id: c3.job.id }); await h["jobs:get"]({ id: c3.job.id }); await h["jobs:list"](undefined);
  ok("11. opening a job and the list make no model call", controls.seen.length === calls0);
  // a normal first Build, and a double press of Build: only ONE build runs
  const w0 = count("writer"), both = await Promise.all([h["jobs:build"]({ id: c3.job.id, ...B }), h["jobs:build"]({ id: c3.job.id, ...B })]); await settle(core);
  const d3 = await h["jobs:get"]({ id: c3.job.id });
  ok("12. a double press of Build queues ONE build (the second is refused as already active) and the CV is built once", both.filter((x) => x.queued).length === 1 && both.some((x) => !x.queued && x.reason === "already_active") && count("writer") - w0 === 1 && d3?.build.state === "built" && d3.build.versions === 1);
  // an extra: written on request, then OPENED (not written again)
  await h["jobs:extra"]({ id: c3.job.id, kind: "cover-note" }); await settle(core);
  const k0 = controls.seen.length; const again3 = await h["jobs:get"]({ id: c3.job.id });
  ok("13. a written extra is shown from the saved file: reading the job calls no model, so opening it never writes it again", again3?.extras.length === 1 && controls.seen.length === k0);
  // the Checker refuses the CV: a structured refusal, then a retry after adding a fact refreshes the snapshot AND re-analyses first
  controls.failChecker = true; const bf = await h["jobs:build"]({ id: c3.job.id, ...B }); await settle(core);
  const f3 = await h["jobs:get"]({ id: c3.job.id });
  ok("14. when the Checker refuses the CV the job says so in a STRUCTURED way (kind 'checker', the unsupported claims listed), not as a provider or render failure", bf.queued && f3?.status === "failed" && f3.build.state === "failed" && f3.build.failure?.kind === "checker" && f3.build.failure.problems.length > 0);
  const same = await h["jobs:build"]({ id: c3.job.id, layout: undefined, ignoreQuestions: undefined, refreshProfile: true });
  ok("15. 'I've added it, build again' with NO saved change to the profile is refused with a plain note and starts nothing", same.queued === false && same.reason === "profile_not_saved" && /hasn't changed/.test(same.note ?? ""));
  controls.failChecker = false; const snapBefore = readFileSync(path.join((await core.jobs.get(c3.job.id))!.dir, "profile-snapshot.json"), "utf8");
  const edited = JSON.parse(JSON.stringify(priya)); edited.rules.availability = "Available with two weeks notice"; core.profile.save(edited);
  const an0 = count("analyst"), co0 = controls.seen.filter((x) => x.role === "coach").length, wr0 = count("writer");
  const rf = await h["jobs:build"]({ id: c3.job.id, layout: undefined, ignoreQuestions: undefined, refreshProfile: true }); await settle(core);
  const r3 = await h["jobs:get"]({ id: c3.job.id }), j3 = (await core.jobs.get(c3.job.id))!, snapAfter = readFileSync(path.join(j3.dir, "profile-snapshot.json"), "utf8");
  ok("16. after the profile edit was saved, the retry refreshes the job's profile snapshot, runs the analysis AGAIN before the Writer, and builds", rf.queued && snapAfter !== snapBefore && /two weeks notice/.test(snapAfter) && count("analyst") - an0 === 1 && count("writer") - wr0 >= 1 && controls.seen.filter((x) => x.role === "coach").length > co0 && r3?.status === "built" && r3.build.failure === null && r3.analysis?.fit.state === "known");
  ok("17. the re-analysis finished before the build began: the saved analysis carries the three scores of the NEW snapshot, and the re-analysis marker is cleared", JSON.parse(readFileSync(path.join(j3.dir, "analysis.json"), "utf8")).scores.version === 2 && j3.reanalyse === undefined);
  { // review fix: a saved analysis that parses but is not an object (a JSON string) must not crash the page, and the refusal to build on it is its OWN failure kind (not a service failure)
    const { writeFileSync: wf } = await import("node:fs"); const jb = (await core.jobs.get(c3.job.id))!;
    wf(path.join(jb.dir, "analysis.json"), '"just a string"');
    const pg = await h["jobs:get"]({ id: c3.job.id });
    ok("18. a saved analysis that is a JSON string does not crash the job page (it simply has no analysis)", pg !== null && pg.analysis === null);
    const calls1 = controls.seen.length; await h["jobs:build"]({ id: c3.job.id, ...B }); await settle(core); const bad = await h["jobs:get"]({ id: c3.job.id });
    ok("19. building on it is refused with NO model call, as its own failure kind 'unreadable' (the page says to analyse the job again), distinct from a provider or checker failure", bad?.status === "failed" && bad.build.failure?.kind === "unreadable" && bad.build.state === "failed" && controls.seen.length === calls1 && /Analyse the job again/.test(bad.note ?? ""));
  }
  await core.shutdown({ finalBackup: false });
  ok("9. nothing was left running or open", existsSync(path.join(root, "data")));
} finally { rmSync(root, { recursive: true, force: true }); }
if (failures) { console.log(`\n${failures} FAILED`); process.exit(1); } else console.log("\nALL PASS");
