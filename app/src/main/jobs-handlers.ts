// The handlers for jobs (phase 4f). The main process turns engine data into what the page shows (rows, a verdict card, a pause message in the approved catalogue's words).
// A link is fetched here (never in the page) by an injected function; any failure becomes the plain reason "link_failed". Nothing is sent to Claude when a job is created.
import { existsSync } from "node:fs";
import path from "node:path";
import type { Handlers } from "./ipc.ts";
import type { Host } from "./core/host.ts";
import type { AppCore } from "./core/app-core.ts";
import type { CreateJobOutcome, UiAnalysis, UiBuild, UiExtra, UiJobDetail, UiJobRow } from "../shared/contract.ts";
import type { JobScores, JobSummary } from "../../../engine/src/job-view.ts";
import type { JobState } from "../../../engine/src/pipeline.ts";
import { toUi } from "./handlers.ts";
import { OPENAI_ACTION_LABELS } from "../../../engine/src/access/messages-openai.ts";

const str = (x: unknown, max = 600) => (typeof x === "string" ? x.slice(0, max) : "");
export const titleOf = (j: JobState) => [j.company, j.role].filter(Boolean).join(", ") || "New job";
// A row for the sidebar, the New job page and History: the skills fit (a number, or none when it is unknown) and ONE marker for "Can you take it". There is no verdict label.
export const toRow = (j: JobState, sum?: JobSummary | null): UiJobRow => ({ id: j.id, title: titleOf(j), status: j.status, analysed: sum ? sum.analysed : typeof j.fit === "number", fit: sum ? sum.fit : typeof j.fit === "number" ? j.fit : null, take: sum?.take ?? null,
  needsYou: j.status === "paused" || j.status === "needs_input" || j.status === "interrupted" || j.status === "failed", created: j.created, updated: j.updated });

// What the job page shows of an analysis: the three scores (new jobs as saved, old jobs derived where the saved checks suffice, else "unavailable"), plus the facts around them.
export function toAnalysis(a: Record<string, any> | null, v: JobScores): UiAnalysis | null {
  if (!a || !v.analysed) return null;
  const f = a.facts ?? {}, mode = f.workMode ?? a.work_mode;
  return {
    fit: { state: v.fit.state, percent: v.fit.state === "known" ? v.fit.percent : null },
    take: { status: v.take.status, reason: str(v.take.reason, 400), quotes: (v.take.quotes ?? []).slice(0, 4).map((q) => str(q, 300)) },
    match: v.match.state === "known" ? { state: "known", summary: v.match.summary, met: v.match.met, notMet: v.match.notMet, unknown: v.match.unknown, items: v.match.items.map((i) => ({ key: i.key, result: i.result, reason: str(i.reason, 400) })), reason: "" }
      : { state: "unavailable", summary: "", met: 0, notMet: 0, unknown: 0, items: [], reason: str(v.match.reason, 300) },
    summary: str(a.summary, 900), location: str(a.location, 120), workMode: mode === "onsite" ? "on-site" : mode === "on_site" ? "on-site" : str(mode === "unknown" || mode === "not_stated" ? "" : mode, 40), salary: a.salary_text ? str(a.salary_text, 120) : null, seniority: str(a.seniority, 60), legacy: v.legacy,
    strengths: (Array.isArray(a.strengths) ? a.strengths : []).slice(0, 8).map((x: any) => str(x?.text, 300)).filter(Boolean), gaps: (Array.isArray(a.gaps) ? a.gaps : []).slice(0, 8).map((x: any) => ({ gap: str(x?.gap, 300), handle: str(x?.handle, 300) })).filter((g: { gap: string }) => g.gap),
  };
}

// Which core events make the page re-read the lists. A recovery signal and a step starting or ending change nothing the lists show (an engine run has about ten steps).
export const eventChangesLists = (e: { type: string }) => e.type !== "recovery" && e.type !== "step";
export function createJobsHandlers(d: { host: Host; now?: () => Date; fetchAd: (url: string) => Promise<{ url: string; text: string }>; push: (rows: UiJobRow[]) => void; openPath?: (file: string) => Promise<string>; reveal?: (file: string) => void }): Pick<Handlers, "jobs:list" | "jobs:get" | "jobs:create" | "jobs:analyse" | "jobs:resume" | "jobs:skip" | "jobs:build" | "jobs:extra" | "jobs:openPdf" | "jobs:reveal"> {
  const now = () => d.now?.() ?? new Date();
  const core = (): AppCore => { const c = d.host.core(); if (!c) throw new Error("not ready"); return c; };
  // Newest first (by when the job was made, so the list does not jump about as jobs change).
  const rows = async () => (await core().jobs.rows()).sort((a, b) => b.job.created.localeCompare(a.job.created)).map((x) => toRow(x.job, x.sum));
  let wired: AppCore | null = null;
  // One listener per core: any job or queue change tells the page to re-read (a short delay merges bursts).
  const wire = (c: AppCore) => { if (wired === c) return; wired = c; let t: ReturnType<typeof setTimeout> | null = null; c.onEvent((e) => { if (!eventChangesLists(e) || t) return; t = setTimeout(async () => { t = null; try { d.push(await rows()); } catch { /* the core was closed */ } }, 50); }); };
  const refuse = (reason: Extract<CreateJobOutcome, { outcome: "refused" }>["reason"], missing: string[] = []): CreateJobOutcome => ({ outcome: "refused", reason, missing });
  const lookup = async (id: string) => { const j = await core().jobs.get(id); if (!j) throw new Error("no such job"); return j; };
  return {
    "jobs:list": () => { wire(core()); return rows(); },
    "jobs:get": async ({ id }): Promise<UiJobDetail | null> => {
      const c = core(); wire(c); const x = await c.jobs.detail(id); if (!x) return null;
      const q = c.queue.snapshot().entries.find((e) => e.id === id);
      const pause = x.job.status === "paused" ? toUi(c.access.describePause(c.jobs.pauseKind(x.job)), c.access.provider() === "openai" ? OPENAI_ACTION_LABELS : undefined) : null;
      const st = x.job.status, f = x.job.failure;
      const build: UiBuild = { state: st === "building" ? "building" : st === "needs_input" && x.job.needs === "fact" ? "needs_fact" : st === "needs_input" && x.job.needs === "layout" ? "needs_layout" : st === "built" ? "built" : st === "failed" && f ? "failed" : "none",
        question: x.question ? str(x.question, 1500) : null, layoutWhy: st === "needs_input" && x.job.needs === "layout" ? str(x.job.note, 300) : null, pdf: x.pdf, versions: x.versions,
        failure: st === "failed" && f ? { kind: f.kind, problems: (f.problems ?? []).slice(0, 6).map((p) => str(p, 300)) } : null };
      const extras: UiExtra[] = Object.entries(x.extras).map(([kind, text]) => ({ kind: kind as UiExtra["kind"], text: str(text, 6000) }));
      // note: a failure note may quote a file path, so paths are scrubbed (the page never gets one)
      return { build, extras, id, title: titleOf(x.job), status: x.job.status, source: x.job.source, url: x.job.url ?? null, note: x.job.note ? x.job.note.replace(/(?:\/[^\s/'"]+){2,}/g, "[path]") : null, analysis: x.job.reanalyse ? null : toAnalysis(x.analysis, x.scores), reanalysing: x.job.reanalyse === true, coach: x.coach ? str(x.coach, 1500) : null, pause, queue: q && (q.state === "queued" || q.state === "running") ? { state: q.state, position: q.position, blocked: q.state === "queued" && c.queue.snapshot().blocked } : null };
    },
    "jobs:create": async ({ text, force }): Promise<CreateJobOutcome> => {
      const c = core(); wire(c); let ad = text.trim(), url: string | undefined, source: "text" | "link" = "text";
      if (/^https?:\/\/\S+$/i.test(ad)) { // one link on its own: read the page (the main process does this, with its own safety checks)
        try { const f = await d.fetchAd(ad); url = f.url; ad = f.text; source = "link"; } catch { return refuse("link_failed"); }
      }
      const r = await c.jobs.create(ad, source, url, { force: force === true, fresh: force === true }); // "Try anyway" on a duplicate of a read-only job starts a fresh job; on any other duplicate it changes nothing
      if (r.ok) return { outcome: "created", job: toRow(r.job) };
      if (r.reason === "duplicate") return { outcome: "duplicate", existing: toRow(r.existing), ...(r.held ? { held: true } : {}) };
      return refuse(r.reason, r.missing ?? []);
    },
    "jobs:analyse": async ({ id }) => { const c = core(), j = await lookup(id); const r = c.jobs.analyse(j); return { queued: r.ok, reason: r.ok ? null : r.reason, note: r.ok ? null : r.note ?? null }; },
    "jobs:resume": async ({ id }) => { const c = core(), j = await lookup(id); const r = c.jobs.resume(j); return { queued: r.ok, reason: r.ok ? null : r.reason, note: r.ok ? null : r.note ?? null }; },
    "jobs:build": async ({ id, layout, ignoreQuestions, refreshProfile }) => { const c = core(), j = await lookup(id); const r = c.jobs.build(j, { layout, ignoreQuestions, refreshProfile }); return { queued: r.ok, reason: r.ok ? null : r.reason, note: r.ok ? null : r.note ?? null }; },
    "jobs:extra": async ({ id, kind }) => { const c = core(), j = await lookup(id); const r = c.jobs.extra(j, kind); return { queued: r.ok, reason: r.ok ? null : r.reason, note: r.ok ? null : r.note ?? null }; },
    "jobs:openPdf": async ({ id }) => { const j = await lookup(id), file = path.join(j.dir, "cv.pdf"); if (!existsSync(file) || !d.openPath) return { opened: false }; return { opened: (await d.openPath(file)) === "" }; },
    "jobs:reveal": async ({ id }) => { const j = await lookup(id), file = path.join(j.dir, "cv.pdf"); if (!existsSync(file) || !d.reveal) return { shown: false }; d.reveal(file); return { shown: true }; },
    "jobs:skip": async ({ id }) => { const c = core(), j = await lookup(id); await c.jobs.skip(j); void now; return { skipped: true }; },
  };
}
