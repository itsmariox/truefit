// ONE read path for what a job's analysis says, for jobs made by this version AND by v0.0.1: the job page, History, the index rebuild, the CSV, the radar and Telegram all read it here.
//  - A new analysis carries its scores (`analysis.scores`, written by code when the analysis was checked). They are read back as they are and NEVER recomputed, so a later profile edit
//    cannot change what an old job showed.
//  - A v0.0.1 analysis has a fit percentage, and the checks the model made against the rules (`constraint_checks`) as they stood when the job started. "Can you take it" and "Job match"
//    are derived from those saved checks, and only where they suffice: the job match also needs the job's own profile snapshot, to know which preferences were set then.
//    Where the saved data is not enough the answer is "unavailable". The saved files are never rewritten, and the old verdict stays in them as raw data (it is just never shown).
import { readFile } from "node:fs/promises";
import path from "node:path";
import { matchSummary, SCORES_VERSION, type Match, type MatchItem, type Take } from "./scoring.ts";
import { upgradeView } from "./profile-upgrade.ts";
import type { Profile } from "./profile.ts";

export type TakeView = Take | { status: "unavailable"; reason: string; quotes: string[]; countries: string[] };
export type JobScores = {
  analysed: boolean;
  legacy: boolean;                                         // analysed by v0.0.1 (no saved scores)
  fit: { state: "known"; percent: number } | { state: "unknown" } | { state: "unavailable" };
  take: TakeView;
  match: (Match & { state: "known" }) | { state: "unavailable"; reason: string };
};
const NO = (why: string) => ({ status: "unavailable" as const, reason: why, quotes: [], countries: [] });
export const UNAVAILABLE = "This job was analysed by an earlier version, so this isn't available.";

const RULE_KEY: Record<string, MatchItem["key"]> = { seniority: "level", salary: "pay", location: "place" };
const RESULT: Record<string, MatchItem["result"]> = { ok: "met", fail: "not_met", unclear: "unknown" };
const note = (x: unknown, max = 300) => (typeof x === "string" ? x.trim().slice(0, max) : "");

// `snapshot` = the job's own saved profile (null when it cannot be read).
export function jobScores(analysis: unknown, snapshot: Profile | null): JobScores {
  const a = analysis && typeof analysis === "object" && !Array.isArray(analysis) ? (analysis as Record<string, any>) : null;
  const gone: JobScores = { analysed: false, legacy: false, fit: { state: "unavailable" }, take: NO("This job hasn't been analysed."), match: { state: "unavailable", reason: "This job hasn't been analysed." } };
  if (!a || !(Array.isArray(a.requirements) || typeof a.fit_percent === "number" || a.scores)) return gone; // an analysis file that says nothing about the job is not an analysis
  const s = a.scores;
  if (s && typeof s === "object" && s.version === SCORES_VERSION && s.take && s.match && Array.isArray(s.match.items)) {
    const pct = s.fit?.percent;
    return { analysed: true, legacy: false, fit: typeof pct === "number" ? { state: "known", percent: Math.max(0, Math.min(100, Math.round(pct))) } : { state: "unknown" }, take: s.take as Take, match: { ...(s.match as Match), state: "known" } };
  }
  // ---- a v0.0.1 analysis ----
  const checks: { rule: string; status: string; note: string }[] = (Array.isArray(a.constraint_checks) ? a.constraint_checks : []).filter((c: any) => c && typeof c.rule === "string" && typeof c.status === "string").map((c: any) => ({ rule: c.rule, status: c.status, note: note(c.note) }));
  const fit: JobScores["fit"] = typeof a.fit_percent === "number" && Number.isFinite(a.fit_percent) ? { state: "known", percent: Math.max(0, Math.min(100, Math.round(a.fit_percent))) } : { state: "unavailable" };
  const rtw = checks.find((c) => c.rule === "right_to_work");
  const take: TakeView = rtw && RESULT[rtw.status] ? { status: rtw.status === "ok" ? "ok" : rtw.status === "fail" ? "blocked" : "unclear", reason: rtw.note || (rtw.status === "ok" ? "Your right-to-work rule was met." : rtw.status === "fail" ? "Your right-to-work rule was not met." : "Your right-to-work rule needed a check."), quotes: [], countries: [] } : NO(UNAVAILABLE);
  let match: JobScores["match"] = { state: "unavailable", reason: UNAVAILABLE };
  const wanted = checks.filter((c) => RULE_KEY[c.rule] && RESULT[c.status]);
  if (snapshot && wanted.length) {
    // The preferences the person had SET when the job was analysed, from the job's own snapshot. Each one that has a saved check shows that result; a set preference the saved checks did not cover is UNKNOWN (never guessed).
    const r = snapshot.rules, set: Record<string, boolean> = { seniority: (r?.seniority?.levels?.length ?? 0) > 0, salary: !!r?.salaryFloor, location: !!(r?.location?.current || r?.location?.targets?.length || r?.location?.workModes?.length) };
    const items: MatchItem[] = (["salary", "location", "seniority"] as const).filter((rule) => set[rule]).map((rule): MatchItem => {
      const c = wanted.find((x) => x.rule === rule);
      return c ? { key: RULE_KEY[rule], result: RESULT[c.status], reason: c.note || "From the checks made when the job was analysed." } : { key: RULE_KEY[rule], result: "unknown", reason: "The checks saved with this job did not cover this preference." };
    });
    const m = { met: items.filter((i) => i.result === "met").length, notMet: items.filter((i) => i.result === "not_met").length, unknown: items.filter((i) => i.result === "unknown").length };
    match = { state: "known", items, ...m, summary: matchSummary(m) };
  }
  return { analysed: true, legacy: true, fit, take, match };
}

export const readSnapshot = async (dir: string): Promise<Profile | null> => {
  try { const p = upgradeView(JSON.parse(await readFile(path.join(dir, "profile-snapshot.json"), "utf8")) as Record<string, unknown>).profile; return p && Array.isArray(p.roles) && p.rules ? p : null; } catch { return null; }
};
export const readAnalysis = async (dir: string): Promise<Record<string, any> | null> => { try { const x = JSON.parse(await readFile(path.join(dir, "analysis.json"), "utf8")); return x && typeof x === "object" && !Array.isArray(x) ? x : null; } catch { return null; } };
export const readJobScores = async (dir: string): Promise<JobScores> => { const a = await readAnalysis(dir); return jobScores(a, a && !("scores" in a) ? await readSnapshot(dir) : null); };

// What the jobs index and the lists keep: counted as analysed whenever an analysis exists (whatever its fit or label), the fit when there is one, and the "Can you take it" marker.
export type JobSummary = { analysed: boolean; fit: number | null; take: "ok" | "unclear" | "blocked" | "unavailable" | "pending" | null };
export function summaryOf(s: JobScores): JobSummary { return { analysed: s.analysed, fit: s.fit.state === "known" ? s.fit.percent : null, take: s.analysed ? s.take.status : null }; }
// A job whose profile was refreshed is waiting for its analysis to be done again: until it finishes every projection (page, sidebar, index, History, CSV, Telegram) says "pending" and shows NO scores, never the old ones.
export const PENDING: JobSummary = { analysed: true, fit: null, take: "pending" };
export const readSummary = async (dir: string, job?: { reanalyse?: boolean }): Promise<JobSummary> => { if (job?.reanalyse) return PENDING; const a = await readAnalysis(dir); return summaryOf(jobScores(a, null)); }; // the index needs no snapshot: the take comes from the saved check

// One plain line for a message (Telegram, the Coach's fallback): "Skills fit 62% · Can you take it: yes · Job match: 1 met · 1 unknown". Nothing is said about whether to apply.
export const TAKE_WORD = { ok: "yes", unclear: "unclear", blocked: "no", unavailable: "unavailable" } as const;
export function scoreLine(s: JobScores): string {
  const fit = s.fit.state === "known" ? `${s.fit.percent}%` : s.fit.state === "unknown" ? "unknown" : "unavailable";
  return `Skills fit ${fit} · Can you take it: ${TAKE_WORD[s.take.status]} · Job match: ${s.match.state === "known" ? s.match.summary : "unavailable"}`;
}
