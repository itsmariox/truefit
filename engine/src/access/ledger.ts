// The usage ledger (phase 3e, PRD 09). Every AI call is recorded in the database (tokens, outcome), including failed and timed-out calls, so the count survives deleting jobs
// and importing. It holds no ad, CV or profile text and no secret. The app shows request counts only: there is no money figure and no spend limit (plans are not billed per call).
import type { Db } from "../store/db.ts";
import type { Mode, Provider } from "./state.ts";

export type UsageRecord = { at: string; job?: string | null; role: string; model?: string | null; mode?: Mode | null; provider?: Provider | null; inTokens?: number; outTokens?: number; costUsd?: number; ok: boolean; errorCode?: number | null; ms?: number | null };

const clampInt = (n: unknown) => (Number.isFinite(Number(n)) && Number(n) > 0 ? Math.min(Math.round(Number(n)), 2_000_000_000) : 0);
export function recordUsage(db: Db, r: UsageRecord): void {
  const cost = Number.isFinite(Number(r.costUsd)) && Number(r.costUsd) > 0 ? Number(r.costUsd) : 0; // never negative, never NaN
  db.run("INSERT INTO usage(at, job, role, model, mode, provider, input_tokens, output_tokens, cost_usd, ok, error_code, ms) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
    r.at, r.job ?? null, r.role, r.model ?? null, r.mode ?? null, r.provider ?? null, clampInt(r.inTokens), clampInt(r.outTokens), cost, r.ok ? 1 : 0, r.errorCode ?? null, r.ms === undefined || r.ms === null ? null : clampInt(r.ms));
}

// The calendar month of the Mac's own time zone (what the user means by "this month").
export function monthRange(now: Date): { from: string; to: string } {
  return { from: new Date(now.getFullYear(), now.getMonth(), 1).toISOString(), to: new Date(now.getFullYear(), now.getMonth() + 1, 1).toISOString() };
}

// How many requests were made this month and in all, per service. Plans are not billed per request, so there is no money here.
export function usageSummary(db: Db, now: Date) {
  const { from, to } = monthRange(now);
  const count = (p: Provider, all: boolean) => Number(db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM usage WHERE provider = ? ${all ? "" : "AND at >= ? AND at < ?"}`, ...[p, ...(all ? [] : [from, to])])!.n);
  return { thisMonth: { claude: count("claude", false), openai: count("openai", false) }, allTime: { claude: count("claude", true), openai: count("openai", true) } };
}
