// Writes every message of the access catalogue as a readable document for the owner to approve (PRD 09 open item). Generated from the code, so it cannot drift:
//   node evals/dump-messages.ts > ../prd/09-messages.md
const M = await import("../src/access/messages.ts");
type S = import("../src/access/state.ts").AccessState;
const NOW = new Date(2026, 10, 17, 10, 0, 0), at = (d: number, h: number, m = 0) => new Date(2026, 10, 17 + d, h, m, 0).toISOString();
const out: string[] = [];
const show = (when: string, m: import("../src/access/messages.ts").Message) => out.push(`**${when}**`, `- Title: ${m.title}`, `- Text: ${m.body}`, `- Buttons: ${m.actions.length ? m.actions.map((a) => `[${M.ACTION_LABELS[a]}]`).join(" ") : "(none)"}`, `- Colour: ${m.tone}`, "");
out.push("# Claude access: the words the user reads", "", "Status: DRAFT for v0.0.2 (plans only: no API key, no spend limit, no notice to tick). The wording needs the owner's approval. Generated from `engine/src/access/messages.ts` by `engine/evals/dump-messages.ts`; edit the code, then regenerate. Every message has a hidden Details text (technical, shown only behind a Details expander and in Copy diagnostics) that is not shown here. Example times use 17 November 2026, 10 am.", "",
  "Rules every message follows (tested): a short title, one to three plain sentences saying what happened and what to do next, no jargon, UK English, never a token, error code or account detail.", "");
out.push("## 1. The line under the Connect button (no tick box)", "", `- Claude: ${M.PLAN_LINE.claude}`, `- ChatGPT: ${M.PLAN_LINE.openai}`, "");
out.push("## 2. The state of the connection (Settings > Claude, and the banner)", "");
const states: [string, S][] = [
  ["Nothing connected yet", { kind: "not_chosen" }],
  ["Subscription, not signed in", { kind: "not_connected", mode: "subscription" }],
  ["Signed in (Pro plan, ends 9 December)", { kind: "connected", mode: "subscription", plan: "pro", expiresAt: at(22, 12), daysLeft: 22 }], ["Signed in (end date unknown)", { kind: "connected", mode: "subscription", plan: null, expiresAt: null, daysLeft: null }],
  ["Sign-in runs out tomorrow at 3 pm", { kind: "expiring_soon", mode: "subscription", plan: "pro", expiresAt: at(1, 15), daysLeft: 1 }], ["Sign-in expired or ended", { kind: "expired", mode: "subscription" }],
  ["Anthropic does not allow the subscription for this account", { kind: "subscription_refused", mode: "subscription" }],
  ["Account on hold", { kind: "account_problem", mode: "subscription", why: "on_hold" }], ["Billing problem", { kind: "account_problem", mode: "subscription", why: "billing" }], ["Verification needed", { kind: "account_problem", mode: "subscription", why: "verification" }],
  ["Subscription usage limit, resets today at 3:40 pm", { kind: "limited", mode: "subscription", resetsAt: at(0, 15, 40) }], ["Subscription usage limit, reset time unknown", { kind: "limited", mode: "subscription", resetsAt: null }],
  ["Claude's program will not start", { kind: "unknown", mode: "subscription", reason: "not_runnable" }], ["Claude did not answer in time", { kind: "unknown", mode: "subscription", reason: "timeout" }],
  ["Could not check (anything else)", { kind: "unknown", mode: "subscription", reason: "other" }],
];
for (const [w, s] of states) show(w, M.describeState(s, NOW));
out.push("## 3. A job that stopped (shown on the job, in a notification, and in Telegram)", "");
const pk = (k: Parameters<typeof M.describePause>[0], w: string, o: Partial<Parameters<typeof M.describePause>[1]> = {}) => show(w, M.describePause(k, { now: NOW, ...o }));
pk("auth", "Needs a new sign-in"); pk("rate_limit", "Usage limit, reset known (today at 3 pm)", { resetsAt: at(0, 15) }); pk("rate_limit", "Usage limit, reset unknown"); pk("unavailable", "Claude cannot be reached"); pk("account", "Account or billing problem"); pk("timeout", "Claude took too long");
pk("setup", "The app could not set Claude up"); pk("isolation", "A safety check stopped the job"); pk("other", "Anything else, job can be resumed"); pk("other", "Anything else, job could not be saved as paused", { pausable: false });
out.push("## 4. Signing in", "");
for (const e of [{ type: "starting" }, { type: "link", url: "https://claude.com/x" }, { type: "waiting_for_browser" }, { type: "code_requested" }, { type: "confirming" }, { type: "link_blocked" }] as const) show(`While signing in: ${e.type.replace(/_/g, " ")}`, M.describeSignInEvent(e));
for (const r of [{ ok: true }, { ok: false, reason: "cancelled" }, { ok: false, reason: "timeout" }, { ok: false, reason: "failed" }, { ok: false, reason: "not_confirmed" }, { ok: false, reason: "not_runnable" }, { ok: false, reason: "already_running" }] as const) show(`Sign-in result: ${r.ok ? "success" : r.reason.replace(/_/g, " ")}`, M.describeSignInResult(r));
out.push("## 5. Test connection", "");
show("Test passed", M.describeTest({ ok: true, costUsd: 0, ms: 900 }, { now: NOW, mode: "subscription" }));
show("Test: Claude could not be reached", M.describeTest({ ok: false, kind: "unreachable" }, { now: NOW, mode: "subscription" }));
show("Test: Claude used a different sign-in than chosen", M.describeTest({ ok: false, kind: "mode_mismatch" }, { now: NOW, mode: "subscription" }));
show("Test: could not start", M.describeTest({ ok: false, kind: "not_started" }, { now: NOW, mode: "subscription" }));
show("Test: something unrecognised", M.describeTest({ ok: false, kind: "other" }, { now: NOW, mode: "subscription" }));
out.push("## 6. Usage lines in Settings (request counts only)", "", "Examples:", "");
out.push(...M.usageLines({ thisMonth: { claude: 12, openai: 0 } }).map((l) => `- ${l}`), ...M.usageLines({ thisMonth: { claude: 3, openai: 4 } }).map((l) => `- ${l}`), "");
console.log(out.join("\n"));
