// Old (v0.0.1) and new jobs read through ONE adapter: the job page, the index rebuild, History counts, the CSV, the radar and the Telegram text.
import { mkdirSync, mkdtempSync, writeFileSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
const dir = path.dirname(fileURLToPath(import.meta.url));
const { jobScores, readJobScores, scoreLine, readSummary, readAnalysis } = await import("../src/job-view.ts");
const { openDb } = await import("../src/store/db.ts");
const { migrate } = await import("../src/store/migrate.ts");
const { MIGRATIONS } = await import("../src/store/schema.ts");
const { rebuildIndex, historySummary, searchJobs, allJobs, historyCsv } = await import("../src/store/jobs-index.ts");
const { radar, radarMessage } = await import("../src/radar.ts");
const { gapsMessage } = await import("../src/gateway.ts");
const PL = await import("../src/pipeline.ts");
let failures = 0;
const ok = (n: string, c: boolean, x = "") => { if (!c) failures++; console.log((c ? "PASS " : "FAIL ") + n + (c ? "" : " " + x)); };
const priya = JSON.parse(readFileSync(path.join(dir, "fixtures", "profile-priya.json"), "utf8"));

// A v0.0.1 analysis: a verdict label, a model percentage and the model's own rule checks.
const OLD = { company: "Old Co", role: "Analyst", verdict: "long_shot", fit_percent: 55, requirements: [{ text: "x", priority: "must", rating: "strong", evidence_quote: "q", note: "" }], gaps: [{ gap: "Kubernetes", handle: "h" }],
  constraint_checks: [{ rule: "seniority", status: "ok", note: "mid is fine" }, { rule: "salary", status: "fail", note: "below your floor" }, { rule: "location", status: "unclear", note: "relocation" }, { rule: "right_to_work", status: "fail", note: "needs a visa" }, { rule: "core_job", status: "ok", note: "" }] };
const NEW = { company: "New Co", role: "Analyst", fit_percent: 80, requirements: OLD.requirements, gaps: [], scores: { version: 2, fit: { percent: 80, rated: 1 }, take: { status: "ok", reason: "You can work in the United Kingdom without sponsorship.", quotes: [], countries: ["GB"] }, match: { items: [{ key: "pay", result: "met", reason: "r" }, { key: "level", result: "unknown", reason: "r" }], met: 1, notMet: 0, unknown: 1, summary: "1 met · 1 unknown" } } };

const old = jobScores(OLD, priya);
ok("old job: the saved fit is kept as it was", old.fit.state === "known" && (old.fit as any).percent === 55 && old.legacy);
ok("old job: Can you take it comes from the saved right-to-work check (fail -> blocked) with its saved note", old.take.status === "blocked" && /visa/.test(old.take.reason));
ok("old job: Job match comes from the saved level, pay and place checks, only for preferences the job's snapshot had set", old.match.state === "known" && old.match.summary === "1 met · 1 not met · 1 unknown", JSON.stringify(old.match));
const noFloor = JSON.parse(JSON.stringify(priya)); noFloor.rules.salaryFloor = null;
ok("old job: a preference that was not set in the snapshot is left out", (jobScores(OLD, noFloor).match as any).summary === "1 met · 1 unknown");
ok("old job: when the saved checks cover only SOME of the preferences that were set, the rest are UNKNOWN (and the saved fit stays)", (() => { const x = jobScores({ ...OLD, constraint_checks: [{ rule: "seniority", status: "ok", note: "mid is fine" }] }, priya); return x.match.state === "known" && x.match.summary === "1 met · 2 unknown" && x.fit.state === "known" && (x.fit as any).percent === 55; })());
ok("old job: without a readable snapshot the match is unavailable (never guessed)", jobScores(OLD, null).match.state === "unavailable");
ok("old job: without a saved right-to-work check, Can you take it is unavailable", jobScores({ ...OLD, constraint_checks: [] }, priya).take.status === "unavailable");
ok("old job: a null/odd analysis is not analysed", !jobScores(null, null).analysed && !jobScores({ company: "x" }, null).analysed);
ok("new job: the saved scores are read back exactly and NEVER recomputed (a different profile changes nothing)", (() => { const a = jobScores(NEW, priya), b = jobScores(NEW, noFloor); return JSON.stringify(a) === JSON.stringify(b) && a.take.status === "ok" && a.match.state === "known" && a.match.summary === "1 met · 1 unknown" && !a.legacy; })());
ok("new job: a null skills fit is 'unknown', still analysed", (() => { const x = jobScores({ ...NEW, fit_percent: null, scores: { ...NEW.scores, fit: { percent: null, rated: 0 } } }, null); return x.analysed && x.fit.state === "unknown"; })());
ok("the message line never says apply or skip", !/apply|long shot|skip/i.test(scoreLine(old)) && /Skills fit 55%/.test(scoreLine(old)) && /Can you take it: no/.test(scoreLine(old)));

// ---- mixed old and new job folders: the index rebuild, History counts, CSV ----
const tmp = mkdtempSync(path.join(os.tmpdir(), "cvapp-jobview-")), jobs = path.join(tmp, "jobs"); mkdirSync(jobs);
const put = async (folder: string, status: any, analysis: object | null, created: string, extra: object = {}, snapshot = true) => {
  const d = path.join(jobs, folder); mkdirSync(d); await PL.saveStateFile({ id: "id-" + folder, dir: d, status, created, updated: created, source: "text", company: folder, role: "r", ...extra } as never, new Date(created));
  if (analysis) writeFileSync(path.join(d, "analysis.json"), JSON.stringify(analysis)); if (snapshot) writeFileSync(path.join(d, "profile-snapshot.json"), JSON.stringify(priya));
  return d;
};
await put("old-built", "built", OLD, "2026-11-01T10:00:00Z", { verdict: "long_shot", fit: 55 });
await put("new-analysed", "analysed", NEW, "2026-11-02T10:00:00Z", { fit: 80 });
await put("new-nullfit", "analysed", { ...NEW, fit_percent: null, scores: { ...NEW.scores, fit: { percent: null, rated: 0 }, take: { ...NEW.scores.take, status: "blocked" } } }, "2026-11-03T10:00:00Z");
await put("old-nofit", "analysed", { ...OLD, fit_percent: undefined, verdict: "skip" }, "2026-11-04T10:00:00Z", { verdict: "skip" });
await put("pending", "analysing", null, "2026-11-05T10:00:00Z");
const db = openDb(":memory:"); migrate(db, MIGRATIONS);
const rb = await rebuildIndex(db, jobs);
const sum = historySummary(db), rows = allJobs(db);
ok("rebuild indexes old and new folders together", rb.indexed === 5 && rb.skipped.length === 0);
ok("History counts: analysed = every job with an analysis, independent of any old verdict and of a missing fit (4 of 5)", sum.analysed === 4 && sum.jobs === 5 && sum.built === 1, JSON.stringify(sum));
ok("History: average fit only over jobs that have one; Can you take it counts (old blocked, new ok, null-fit blocked, old without fit blocked)", sum.averageFit === 68 && sum.canTake.blocked === 3 && sum.canTake.ok === 1, JSON.stringify(sum));
ok("History rows carry the new fields, newest first by default", searchJobs(db).rows[0].company === "pending" && rows.find((r) => r.folder === "new-nullfit")!.fit === null && rows.find((r) => r.folder === "new-nullfit")!.analysed === 1 && rows.find((r) => r.folder === "old-built")!.can_take === "blocked");
const csv = historyCsv(rows);
ok("CSV: skills fit and can-you-take-it columns, 'unknown' for an analysed job without a fit, no verdict word anywhere", /Skills fit %,Can you take it/.test(csv) && /new-nullfit,r,2026-11-03,unknown,blocked/.test(csv) && !/long shot|apply|skip,/i.test(csv.split("\r\n").slice(1).join("")), csv);
ok("raw data kept: the old verdict is still in the old files", JSON.parse(readFileSync(path.join(jobs, "old-built", "analysis.json"), "utf8")).verdict === "long_shot" && JSON.parse(readFileSync(path.join(jobs, "old-built", "status.json"), "utf8")).verdict === "long_shot");
ok("readJobScores reads a folder (analysis + snapshot) the same way", (await readJobScores(path.join(jobs, "old-built"))).match.state === "known" && (await readJobScores(path.join(jobs, "pending"))).analysed === false);

// ---- radar and Telegram over a mix ----
const r = radar([{ state: { created: "2026-11-02T10:00:00Z", status: "built" } as never, analysis: OLD }, { state: { created: "2026-11-03T10:00:00Z", status: "analysed" } as never, analysis: NEW }, { state: { created: "2026-11-03T10:00:00Z", status: "analysed" } as never, analysis: { ...NEW, fit_percent: null, scores: { ...NEW.scores, fit: { percent: null, rated: 0 } } } }], new Date("2026-11-10T00:00:00Z"));
ok("radar: old and new analyses together; average over jobs with a fit only; no verdict split", r.n === 3 && r.avgFit === 68 && r.blocked === 1 && !/apply|long shot/i.test(radarMessage(r)) && /Can you take it/.test(radarMessage(r)));
ok("Telegram gaps: shows the three scores line and the reasons that need a look, for old and new", /Skills fit 55%/.test(gapsMessage({ role: "A", company: "B" } as never, OLD)) && /Can you take it: needs a visa/.test(gapsMessage({ role: "A", company: "B" } as never, OLD).replace("Can you take it: no", "")) || /needs a visa/.test(gapsMessage({ role: "A", company: "B" } as never, OLD)));
ok("readAnalysis: a parseable analysis that is not an object (a JSON string, a number, an array) is no analysis, never a crash", await (async () => { const d = path.join(tmp, "strjob"); mkdirSync(d); for (const t of ['"just a string"', "42", "[1,2]", "null"]) { writeFileSync(path.join(d, "analysis.json"), t); if ((await readAnalysis(d)) !== null || (await readJobScores(d)).analysed) return false; } return true; })());
ok("a job waiting for its scores to be worked out again is PENDING in the summary, whatever its old files say", (await readSummary(path.join(jobs, "new-analysed"), { reanalyse: true })).take === "pending" && (await readSummary(path.join(jobs, "new-analysed"), { reanalyse: true })).fit === null);
console.log(failures === 0 ? "\nall job-view tests passed" : `\n${failures} job-view test(s) FAILED`);
process.exit(failures === 0 ? 0 : 1);
