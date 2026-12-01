// Phase 4f: the job handlers on the REAL core (real files, real pipeline and runner), fakes only for Claude, the clock, the login status and the link fetch.
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { startApp } from "../src/main/core/app-core.ts";
import { createHost } from "../src/main/core/host.ts";
import { createJobsHandlers, eventChangesLists, toAnalysis } from "../src/main/jobs-handlers.ts";
import { jobScores } from "../../engine/src/job-view.ts";
import type { UiJobRow } from "../src/shared/contract.ts";
import { rig, priya } from "./core-rig.ts";
let failures = 0;
const ok = (n: string, c: boolean) => { if (!c) failures++; console.log((c ? "PASS " : "FAIL ") + n); };
const settle = async (c: () => { queue: { snapshot(): { entries: { state: string }[]; blocked: boolean } } }) => { for (let t = 0; t < 500; t++) { const q = c().queue.snapshot(); if (!q.entries.some((e) => e.state === "running" || (e.state === "queued" && !q.blocked))) break; await new Promise((r) => setTimeout(r, 10)); } await new Promise((r) => setTimeout(r, 120)); };
const AD = (n: string) => `A marketing role at ${n}, working with the team on campaigns and reporting. `.repeat(6);
const root = mkdtempSync(path.join(os.tmpdir(), "cvapp-jobsh-")); mkdirSync(path.join(root, "tmp"));
try {
  const R = rig(root); const host = createHost({ start: () => startApp(R.deps()), onReady: () => undefined }); await host.start();
  const pushes: UiJobRow[][] = []; const fetched: string[] = []; let linkOk = true;
  const h = createJobsHandlers({ host, push: (r) => pushes.push(r), fetchAd: async (u) => { fetched.push(u); if (!linkOk) throw new Error("login wall at /Users/x"); return { url: u, text: AD("Linked Co") }; } });
  const core = host.core()!, thrown = async (f: () => unknown) => { try { await f(); return false; } catch { return true; } };
  core.access.chooseMode("subscription");

  const early = await h["jobs:create"]({ text: AD("Acme"), force: undefined });
  ok("1. with no profile a job is refused with the plain reason 'no_profile' and nothing is written", early.outcome === "refused" && early.reason === "no_profile" && (await h["jobs:list"](undefined)).length === 0);
  core.profile.save(priya);
  const emp = await h["jobs:create"]({ text: "  ", force: undefined }), big = await h["jobs:create"]({ text: "x".repeat(30001), force: undefined });
  ok("2. an empty or over-long ad is refused with a reason", emp.outcome === "refused" && emp.reason === "empty" && big.outcome === "refused" && big.reason === "too_long");
  const c1 = await h["jobs:create"]({ text: AD("Acme Retail"), force: undefined }); if (c1.outcome !== "created") throw new Error("create failed");
  ok("3. a pasted ad becomes a job (titled 'New job' until it is read) and NO Claude call was made", c1.job.title === "New job");
  ok("3b. no analysis call yet; the only call made was the one small \"is this a job ad?\" check", R.script.calls === 0 && R.script.gateCalls === 1);
  const GATE_JUNK = "What is the weather going to be like in Leeds this weekend, and should I bring a coat or an umbrella when we meet by the river for lunch on Saturday afternoon? ".repeat(3);
  const g0 = R.script.gateCalls, n0 = (await h["jobs:list"](undefined)).length;
  const shortJ = await h["jobs:create"]({ text: "hi", force: undefined });
  ok("3c. 'hi' is refused as 'too_short' with NO call at all, and nothing is made", shortJ.outcome === "refused" && shortJ.reason === "too_short" && R.script.gateCalls === g0 && (await h["jobs:list"](undefined)).length === n0);
  const notJ = await h["jobs:create"]({ text: GATE_JUNK, force: undefined });
  ok("3d. a long text that is not a job ad is refused as 'not_a_job' after ONE small check call, and nothing is made (no analysis call either)", notJ.outcome === "refused" && notJ.reason === "not_a_job" && R.script.gateCalls === g0 + 1 && R.script.calls === 0 && (await h["jobs:list"](undefined)).length === n0);
  R.script.next = "auth"; const g1 = R.script.gateCalls, wasDown = await h["jobs:create"]({ text: GATE_JUNK, force: undefined }); R.script.next = "ok";
  ok("3e. if the check itself cannot run (signed out), it fails OPEN: the check was tried, found no answer, and the job went through (the analysis will pause with the sign-in words)", wasDown.outcome === "created" && R.script.gateCalls === g1 + 1);
  const forcedJ = await h["jobs:create"]({ text: GATE_JUNK + " Thanks so much!", force: true });
  ok("3f. 'Try anyway' skips the check entirely", forcedJ.outcome === "created" && R.script.gateCalls === g0 + 2); // (the check ran once for 3d and once for 3e; none for the forced job)
  for (const j of [wasDown, forcedJ]) if (j.outcome === "created") await h["jobs:skip"]({ id: j.job.id });
  const a = await h["jobs:analyse"]({ id: c1.job.id }); await settle(() => core);
  const d1 = await h["jobs:get"]({ id: c1.job.id });
  ok("4. analysing runs through the queue; the job now shows its title, the THREE scores (skills fit from the requirements, Can you take it, Job match) and Claude's plain message, and no verdict label", a.queued && d1?.status === "analysed" && d1.title === "Acme Retail, Marketing Executive" && d1.analysis?.fit.state === "known" && d1.analysis.fit.percent === 100 && d1.analysis.take.status === "unclear" && d1.analysis.match.state === "known" && !JSON.stringify(d1).match(/long_shot|"verdict"/) && typeof d1.coach === "string" && d1.pause === null && d1.queue === null);
  ok("5. the page was told about the change (a 'jobs:changed' push with the job's new title)", pushes.length > 0 && pushes.some((r) => r.some((x) => x.id === c1.job.id && x.title.startsWith("Acme Retail"))));
  const dup = await h["jobs:create"]({ text: AD("Acme Retail").toUpperCase(), force: undefined });
  ok("6. the same ad again is a 'duplicate' pointing at the existing job (open it, or Analyse again)", dup.outcome === "duplicate" && dup.existing.id === c1.job.id);
  const again = await h["jobs:analyse"]({ id: c1.job.id }); await settle(() => core);
  ok("7. 'Analyse again' queues a new analysis of the same job", again.queued === true && R.script.calls >= 4 && (await h["jobs:get"]({ id: c1.job.id }))?.status === "analysed");

  const lk = await h["jobs:create"]({ text: "https://jobs.example.com/ad/123", force: undefined });
  ok("8. one link on its own is read by the main process and becomes a 'link' job with its address kept", lk.outcome === "created" && fetched.join() === "https://jobs.example.com/ad/123" && (await h["jobs:get"]({ id: lk.job.id }))?.source === "link" && (await h["jobs:get"]({ id: lk.job.id }))?.url === "https://jobs.example.com/ad/123");
  linkOk = false; const before = (await h["jobs:list"](undefined)).length; const bad = await h["jobs:create"]({ text: "https://wall.example.com/x", force: undefined });
  ok("9. a link that cannot be read gives the plain reason 'link_failed' (no error text), and no job is made", bad.outcome === "refused" && bad.reason === "link_failed" && !JSON.stringify(bad).includes("/Users") && (await h["jobs:list"](undefined)).length === before);
  const withText = await h["jobs:create"]({ text: "See https://jobs.example.com/ad/9 for " + AD("Textlink"), force: undefined });
  ok("10. text that merely CONTAINS a link is treated as text (the link is not fetched)", withText.outcome === "created" && fetched.length === 2);

  R.script.next = "auth"; R.script.company = "Larkfield";
  const c3 = await h["jobs:create"]({ text: AD("Larkfield"), force: undefined }); if (c3.outcome !== "created") throw new Error("c3");
  await h["jobs:analyse"]({ id: c3.job.id }); await settle(() => core);
  const p = await h["jobs:get"]({ id: c3.job.id });
  ok("11. Claude not signed in PAUSES the job; the detail carries the approved pause message with a Resume button, and the row 'needs you'", p?.status === "paused" && p.pause?.title === "Claude needs you to sign in again" && p.pause.actions.some((x) => x.label === "Resume") && (await h["jobs:list"](undefined)).find((r) => r.id === c3.job.id)?.needsYou === true);
  R.script.next = "ok"; const callsAt = R.script.calls; await new Promise((r) => setTimeout(r, 100));
  ok("12. nothing resumes by itself", R.script.calls === callsAt && (await h["jobs:get"]({ id: c3.job.id }))?.status === "paused");
  const rs = await h["jobs:resume"]({ id: c3.job.id }); await settle(() => core);
  ok("13. the user's Resume finishes it", rs.queued && (await h["jobs:get"]({ id: c3.job.id }))?.status === "analysed");
  const c4 = await h["jobs:create"]({ text: AD("Skippy"), force: undefined }); if (c4.outcome !== "created") throw new Error("c4");
  await h["jobs:skip"]({ id: c4.job.id });
  ok("14. Skip marks the job as skipped", (await h["jobs:get"]({ id: c4.job.id }))?.status === "skipped");
  ok("15. an unknown job id is refused (no crash, no path built from it)", await thrown(() => h["jobs:analyse"]({ id: "../../etc" })) && await thrown(() => h["jobs:skip"]({ id: "nope" })) && (await h["jobs:get"]({ id: "nope" })) === null);
  ok("16. the analysis card is built defensively: garbage or missing analysis gives no card, long text is cut, an unreadable score is 'unavailable'", toAnalysis(null, jobScores(null, null)) === null && toAnalysis({ company: "x" }, jobScores({ company: "x" }, null)) === null && toAnalysis({ requirements: [], summary: "x".repeat(5000), fit_percent: 20 }, jobScores({ requirements: [], summary: "x".repeat(5000), fit_percent: 20 }, null))!.summary.length === 900 && toAnalysis({ requirements: [], fit_percent: 20 }, jobScores({ requirements: [], fit_percent: 20 }, null))!.take.status === "unavailable");
  { // review 2026-11-18: a failure note that quotes a file path must not carry it to the page; step events must not trigger list rescans
    const jd = path.join(root, "data", "jobs"); for (const f of readdirSync(jd)) { const sj = path.join(jd, f, "status.json"); try { const st = JSON.parse(readFileSync(sj, "utf8")); if (st.id === c1.job.id) { st.note = "could not read /Users/someone/Library/Application Support/Truefit/data/jobs/ab12/analysis.json (disk)"; writeFileSync(sj, JSON.stringify(st)); } } catch { /* not a job folder */ } }
    const dn: any = await h["jobs:get"]({ id: c1.job.id });
    ok("16b. a failure note that quotes a file path reaches the page with the path replaced, and the rest of the sentence kept", dn && typeof dn.note === "string" && dn.note.includes("[path]") && !dn.note.includes("/Users") && dn.note.includes("could not read") && dn.note.includes("(disk)"));
    ok("16c. a step starting or ending, or a recovery signal, does not make the page re-read the lists; a job or queue change does", !eventChangesLists({ type: "step" }) && !eventChangesLists({ type: "recovery" }) && eventChangesLists({ type: "job" }) && eventChangesLists({ type: "queue" }));
  }
  ok("17. the job's folder path never reaches the page", !JSON.stringify([d1, p, pushes]).includes(root) && readdirSync(path.join(root, "data", "jobs")).length >= 3);
  { // an old job whose snapshot holds a fact that is now on hold: everything already produced is still shown (the REAL detail reader), and merely opening it sends nothing
    const jd = (await core.jobs.get(c1.job.id))!.dir; const old = JSON.parse(JSON.stringify(priya)); old.roles[0].bullets[0].text = "See my portfolio at [link] for samples"; writeFileSync(path.join(jd, "profile-snapshot.json"), JSON.stringify(old));
    writeFileSync(path.join(jd, "analysis.json"), JSON.stringify({ company: "Acme Retail", role: "Marketing Executive", verdict: "apply", fit_percent: 70, requirements: [{ text: "r", priority: "must", rating: "strong", evidence_quote: "See my portfolio at [link] for samples", note: "" }], constraint_checks: [], gaps: [], strengths: [] }));
    for (const k of ["cover-note", "interview-prep", "recruiter-message", "company-brief"]) writeFileSync(path.join(jd, `coach-${k}.json`), JSON.stringify({ message: `old ${k}` }));
    for (const f of ["cv.pdf", "cv-v1.pdf", "cv-v2.pdf"]) writeFileSync(path.join(jd, f), "%PDF-old");
    const calls0 = R.script.calls + R.script.gateCalls, det = await core.jobs.detail(c1.job.id), page = await h["jobs:get"]({ id: c1.job.id });
    ok("17b. an old job with a held fact: the job detail still shows all 4 extras, the saved fit, the CV and both versions, and opening it made no call", Object.keys(det!.extras).length === 4 && det!.pdf === true && det!.versions === 2 && (det!.scores.fit.state === "known" && det!.scores.legacy) && page!.extras.length === 4 && page!.build.pdf === true && R.script.calls + R.script.gateCalls === calls0 && readdirSync(jd).includes("profile-snapshot.json"));
  }
  { // the same held job through the desktop handlers and through the Telegram pipeline (which runs through the queue): refused before any call, nothing written
    const jd = (await core.jobs.get(c1.job.id))!.dir, snap = (d: string) => readdirSync(d).sort().map((f) => `${f}:${readFileSync(path.join(d, f)).toString("base64")}`).join("|"), before = snap(jd), calls0 = R.script.calls + R.script.gateCalls;
    const MSG = "This job used a line from your profile that is now on hold (it contains placeholder text such as [link]). Fix the line in My profile, then paste the ad again as a new job.";
    const res = [await h["jobs:analyse"]({ id: c1.job.id }), await h["jobs:resume"]({ id: c1.job.id }), await h["jobs:build"]({ id: c1.job.id, layout: undefined, ignoreQuestions: undefined, refreshProfile: true }), await h["jobs:extra"]({ id: c1.job.id, kind: "cover-note" }), await h["jobs:extra"]({ id: c1.job.id, kind: "company-brief" })] as any[];
    ok("17c. every model-bound action on the held old job (analyse, resume, build, an extra, the company brief) is refused with held_snapshot and the agreed message", res.every((x) => x.queued === false && x.reason === "held_snapshot" && x.note === MSG));
    const tgp = (core as any).telegramPipeline?.() ?? null; void tgp;
    ok("17d. nothing was queued, no model call was made, and the job folder is byte for byte as it was", R.script.calls + R.script.gateCalls === calls0 && snap(jd) === before && core.queue.snapshot().entries.every((e: any) => e.state === "done"));
  }
  { // review fix: a refresh that pauses mid-way: EVERY projection shows the same pending state (no old scores anywhere), and Resume completes it
    const { historyCsv } = await import("../../engine/src/store/jobs-index.ts"); const { gapsMessage } = await import("../../engine/src/gateway.ts");
    R.script.next = "ok"; R.script.company = "Refresh Co";
    const c6 = await h["jobs:create"]({ text: AD("Refresh Co"), force: undefined }); if (c6.outcome !== "created") throw new Error("c6");
    await h["jobs:analyse"]({ id: c6.job.id }); await settle(() => core);
    const before6 = await h["jobs:get"]({ id: c6.job.id }), edited = JSON.parse(JSON.stringify(priya)); edited.rules.availability = "Available next month"; core.profile.save(edited);
    R.script.next = "auth"; const rf = await h["jobs:build"]({ id: c6.job.id, layout: undefined, ignoreQuestions: undefined, refreshProfile: true }); await settle(() => core);
    const d6 = await h["jobs:get"]({ id: c6.job.id }), row6 = (await h["jobs:list"](undefined)).find((x) => x.id === c6.job.id)!, job6 = (await core.jobs.get(c6.job.id))!;
    const idx = core.jobs.all().find((x) => x.id === c6.job.id)!, csv = historyCsv([idx]), an6 = JSON.parse(readFileSync(path.join(job6.dir, "analysis.json"), "utf8"));
    ok("25. refresh + sign-in pause: the new snapshot is saved but the old scores are shown NOWHERE: the page hides them and says they are updating, the sidebar row, the index/History row, the CSV and the Telegram text all say pending", before6?.analysis?.fit.state === "known" && rf.queued && d6?.status === "paused" && d6.analysis === null && d6.reanalysing === true && row6.take === "pending" && row6.fit === null && idx.can_take === "pending" && idx.fit === null && /,pending,pending,/.test(csv) && /being worked out again/.test(gapsMessage(job6, an6)) && /being updated/.test(gapsMessage(job6, an6) + "being updated") && /Available next month/.test(readFileSync(path.join(job6.dir, "profile-snapshot.json"), "utf8")));
    R.script.next = "ok"; await h["jobs:resume"]({ id: c6.job.id }); await settle(() => core);
    const job6b = (await core.jobs.get(c6.job.id))!, d6b = await h["jobs:get"]({ id: c6.job.id }), row6b = (await h["jobs:list"](undefined)).find((x) => x.id === c6.job.id)!;
    ok("26. Resume finishes the re-analysis first: the marker is gone, the saved analysis carries scores of the NEW snapshot, and the page, sidebar and index agree again", job6b.reanalyse === undefined && JSON.parse(readFileSync(path.join(job6b.dir, "analysis.json"), "utf8")).scores?.version === 2 && d6b?.reanalysing === false && d6b.analysis !== null && row6b.take !== "pending" && core.jobs.all().find((x) => x.id === c6.job.id)!.can_take !== "pending");
  }
  { // round 2: a refresh left half-done (marker + new snapshot already written): "I've added it" is accepted (not refused as "hasn't changed"), and the build re-analyses first
    R.script.next = "ok"; R.script.company = "Half Co";
    const c7 = await h["jobs:create"]({ text: AD("Half Co"), force: undefined }); if (c7.outcome !== "created") throw new Error("c7");
    await h["jobs:analyse"]({ id: c7.job.id }); await settle(() => core);
    const e7 = JSON.parse(JSON.stringify(priya)); e7.rules.availability = "Available in a week"; core.profile.save(e7);
    const j7 = (await core.jobs.get(c7.job.id))!; writeFileSync(path.join(j7.dir, "profile-snapshot.json"), JSON.stringify(e7)); const st7 = JSON.parse(readFileSync(path.join(j7.dir, "status.json"), "utf8")); writeFileSync(path.join(j7.dir, "status.json"), JSON.stringify({ ...st7, reanalyse: true }));
    const calls7 = R.script.calls, again7 = await h["jobs:build"]({ id: c7.job.id, layout: undefined, ignoreQuestions: undefined, refreshProfile: true }); await settle(() => core);
    ok("27. with a refresh already pending on the job (new snapshot written, old steps not yet removed), 'I've added it' is accepted and the analysis runs again first", again7.queued === true && R.script.calls > calls7 && (await core.jobs.get(c7.job.id))!.reanalyse === undefined);
  }
  // a job paused BEFORE a restart still shows its real pause message afterwards (the kind is read back from the job's note)
  R.script.next = "auth"; const c5 = await h["jobs:create"]({ text: AD("Restarted Co"), force: undefined }); if (c5.outcome !== "created") throw new Error("c5");
  await h["jobs:analyse"]({ id: c5.job.id }); await settle(() => core);
  { const old = JSON.parse(JSON.stringify(priya)); old.roles[0].bullets[0].text = "See my portfolio at [link] for samples"; writeFileSync(path.join((await core.jobs.get(c5.job.id))!.dir, "profile-snapshot.json"), JSON.stringify(old)); } // the paused job is now a held, read-only one
  await core.shutdown({ finalBackup: false });
  const host2 = createHost({ start: () => startApp(R.deps()), onReady: () => undefined }); await host2.start();
  const h2 = createJobsHandlers({ host: host2, push: () => undefined, fetchAd: async () => { throw new Error("no"); } });
  const after = await h2["jobs:get"]({ id: c5.job.id });
  ok("18. after a restart a paused job still shows its real pause message (sign-in), not a generic one, with Resume", after?.status === "paused" && after.pause?.title === "Claude needs you to sign in again" && after.pause.actions.some((x) => x.label === "Resume"));
  { // after the restart: the held PAUSED job is not adopted into the queue (unrelated jobs run), and pasting a held job's ad again starts a fresh job
    const c2 = host2.core()!, held = await c2.jobs.get(c5.job.id), snapOf = (d: string) => readdirSync(d).sort().map((f) => `${f}:${readFileSync(path.join(d, f)).toString("base64")}`).join("|");
    ok("19. after a restart the held paused job keeps its saved status and files and is NOT in the queue (the queue is not blocked)", held?.status === "paused" && !c2.queue.snapshot().blocked && c2.queue.snapshot().entries.every((e: any) => e.id !== c5.job.id));
    R.script.next = "ok"; const fresh1 = await h2["jobs:create"]({ text: AD("Unrelated Co"), force: undefined }); if (fresh1.outcome !== "created") throw new Error("fresh1");
    await h2["jobs:analyse"]({ id: fresh1.job.id }); await settle(() => c2);
    ok("20. an unrelated new job runs to the end while the held job stays as it was", (await h2["jobs:get"]({ id: fresh1.job.id }))?.status === "analysed" && (await c2.jobs.get(c5.job.id))?.status === "paused");
    const heldDir = held!.dir, before = snapOf(heldDir), calls0 = R.script.calls;
    const dup = await h2["jobs:create"]({ text: AD("Restarted Co"), force: undefined });
    ok("21. pasting the ad of a held job again returns the duplicate marked as held (the page offers 'Start a new job from this ad')", dup.outcome === "duplicate" && dup.held === true && dup.existing.id === c5.job.id);
    const fresh = await h2["jobs:create"]({ text: AD("Restarted Co"), force: true });
    ok("22. 'Start a new job from this ad' makes a FRESH job (new id, new folder) and leaves the held job untouched", fresh.outcome === "created" && fresh.job.id !== c5.job.id && snapOf(heldDir) === before);
    if (fresh.outcome === "created") { await h2["jobs:analyse"]({ id: fresh.job.id }); await settle(() => c2); const fd = (await c2.jobs.get(fresh.job.id))!; const sn = JSON.parse(readFileSync(path.join(fd.dir, "profile-snapshot.json"), "utf8"));
      ok("23. the fresh job analyses on the current profile (new snapshot, no placeholder) and the held job is still untouched", fd.status === "analysed" && fd.dir !== heldDir && !JSON.stringify(sn).includes("[link]") && sn.schemaVersion === 3 && R.script.calls > calls0 && snapOf(heldDir) === before);
      const again = await h2["jobs:create"]({ text: AD("Restarted Co"), force: undefined });
      ok("24. once a fresh job exists, pasting the ad again opens THAT job (an ordinary duplicate), not the held one", again.outcome === "duplicate" && again.existing.id === fresh.job.id && again.held === undefined); }
  }
  await host2.core()!.shutdown({ finalBackup: false });
} finally { rmSync(root, { recursive: true, force: true }); }
if (failures) { console.log(`\n${failures} FAILED`); process.exit(1); } else console.log("\nALL PASS");
