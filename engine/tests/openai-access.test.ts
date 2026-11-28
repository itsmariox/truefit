// OpenAI access end to end (phase 5): the access service, the runtime, the REAL pipeline and runner and the usage ledger, on a pretend OpenAI service on localhost. The
// ChatGPT-plan path, the pauses and what the access state says, and that this Mac's choice of service is never exported.
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { startFakeOpenAI, sse, completed, httpError } from "./openai-fake-server.ts";
const dir = path.dirname(fileURLToPath(import.meta.url));
const { openDb } = await import("../src/store/db.ts");
const { migrate } = await import("../src/store/migrate.ts");
const { MIGRATIONS } = await import("../src/store/schema.ts");
const { setSettings, getSettings } = await import("../src/store/settings-store.ts");
const { MemorySecretStore, SECRET_NAMES } = await import("../src/store/secrets.ts");
const { createAccessRuntime } = await import("../src/access/runtime.ts");
const { PLAN_SCOPE } = await import("../src/access/openai-plan.ts");
const { testOpenAIConnection } = await import("../src/access/openai-connect.ts");
const M = await import("../src/access/messages-openai.ts");
const { ACTION_LABELS } = await import("../src/access/messages.ts");
const { EXIT } = await import("../src/agents/errors.ts");
const PL = await import("../src/pipeline.ts");
let failures = 0; const ok = (n: string, c: boolean) => { if (!c) failures++; console.log((c ? "PASS " : "FAIL ") + n); };
const priya = JSON.parse(readFileSync(path.join(dir, "fixtures", "profile-priya.json"), "utf8"));
const T0 = new Date(2026, 10, 19, 10, 0, 0).getTime();
const { profileToPersona } = await import("../src/profile.ts"); const ctx = profileToPersona(priya, new Date());
const analysis = { company: "Acme Retail", role: "Marketing Executive", location: "Leeds", work_mode: "hybrid", salary_text: null, salary_min_gbp: null, seniority: "mid", years_required: 2, experience: { years: 8, basis: "d" }, requirements: [{ text: "r", priority: "must", rating: "strong", evidence_quote: ctx.bullets[1].text.slice(0, 60), note: "" }], constraint_checks: [], focus_id: 1, focus_note: "", fit_percent: 70, fit_note: "", verdict: "apply", strengths: [], gaps: [], unverified_needed: [], injection_suspected: false, summary: "" };

type Script = (n: number, body: any) => { status?: number; body?: object; events?: object[] } | "ok";
async function rig(o: { script?: Script; plan?: object | null } = {}) {
  const root = mkdtempSync(path.join(os.tmpdir(), "cvapp-oai-rt-")), db = openDb(":memory:"); migrate(db, MIGRATIONS); const secrets = new MemorySecretStore(); let clock = T0; const now = () => new Date(clock);
  let n = 0, refreshes = 0; const auths: (string | undefined)[] = [];
  const srv = await startFakeOpenAI({
    "POST /v1/responses": (r, res) => { auths.push(r.headers.authorization); const i = n++, out = o.script?.(i, r.body) ?? "ok";
      if (out === "ok") return sse(res, completed(/Fit analysis/.test(r.body.instructions) ? analysis : { message: "ok" }, { input_tokens: 2000, output_tokens: 300, input_tokens_details: { cached_tokens: 0 } }));
      if (out.events) return sse(res, out.events); return httpError(res, out.status ?? 500, out.body ?? {}); },
    "POST /api/accounts/oauth/token": (_r, res) => { refreshes++; httpError(res, 200, { access_token: "ACCESS-RENEWED", refresh_token: "REFRESH-RENEWED", expires_in: 3600, scope: `${PLAN_SCOPE} openid offline_access` }); },
  });
  const cfg = { models: { analyst: "claude-x", writer: "claude-x", checker: "claude-x", coach: "claude-x" }, agentTimeoutSeconds: 5, researchTimeoutSeconds: 5, maxAdChars: 30000 };
  const rt = createAccessRuntime({ db, secrets, statusRunner: async () => { throw new Error("the Claude program must not be asked when OpenAI is chosen"); }, query: (() => { throw new Error("Claude must not be called when OpenAI is chosen"); }) as never, now,
    openai: { baseUrl: srv.url + "/v1", authBase: srv.url }, base: { tone: "friendly", config: cfg, skillsDir: path.join(dir, "..", "skills"), tmpRoot: root, env: { PATH: "/usr/bin" }, now } });
  const jobsDir = path.join(root, "jobs"); mkdirSync(jobsDir);
  const pl = PL.createPipeline({ jobsDir, profile: priya, runnerFor: rt.runnerFor, renderer: {} as never, fonts: {} as never, config: { accent: "oxford", resumeProfile: "snapshot" }, now });
  const analyse = async () => { const j = await pl.createJob("An ad about marketing. ".repeat(10), "text"); try { const r = await pl.analyse(j); return { job: r.job, err: null as any }; } catch (e: any) { return { job: e.job ?? j, err: e }; } };
  const rows = () => db.all<{ role: string; ok: number; error_code: number | null; mode: string; model: string; cost_usd: number }>("SELECT role, ok, error_code, mode, model, cost_usd FROM usage ORDER BY id");
  const record = (over: object = {}) => ({ version: 1, issuer: srv.url, clientId: "oaiapp_x", subject: "sub", idToken: "ID.T.1", accessToken: "ACCESS-1", refreshToken: "REFRESH-1", scopes: [PLAN_SCOPE, "openid"], expiresAt: new Date(clock + 3600_000).toISOString(), savedAt: new Date(clock).toISOString(), ...over });
  return { root, db, secrets, srv, rt, pl, analyse, rows, auths, refreshes: () => refreshes, record, advance: (ms: number) => { clock += ms; }, cleanup: async () => { await srv.close(); rmSync(root, { recursive: true, force: true }); } };
}

// ---------- the choice of service ----------
{ const r = await rig(); const a = r.rt.access;
  ok("provider: Claude is the default, and the default state is 'not chosen'", a.provider() === "claude" && (await a.state()).kind === "not_chosen");
  a.chooseMode("subscription"); a.chooseProvider("openai");
  ok("provider: choosing OpenAI forgets the chosen way to connect and says 'not chosen' again, without ever asking the Claude program", a.provider() === "openai" && getSettings(r.db).settings["claude.mode"] === null && (await a.state()).kind === "not_chosen");
  ok("provider: the setting refuses anything but claude or openai", !setSettings(r.db, { "ai.provider": "gemini" as never }, new Date()).ok);
  await r.cleanup(); }

// ---------- ChatGPT-plan path ----------
{ const r = await rig(); const a = r.rt.access; a.chooseProvider("openai"); a.chooseMode("subscription");
  ok("plan: with no sign-in saved the state is 'not connected' (from the sign-in record, never the Claude program)", (await a.state()).kind === "not_connected");
  const none = await r.analyse(); ok("plan: a job with no sign-in PAUSES (auth) and nothing is sent", none.err?.kind === "auth" && r.auths.length === 0);
  await r.secrets.set(SECRET_NAMES.openaiPlan, JSON.stringify(r.record())); a.signedIn();
  ok("plan: with a sign-in saved the state is 'connected'", (await a.state()).kind === "connected");
  const good = await r.analyse(); ok("plan: the call carries the plan token as bearer, the job is analysed, and the ledger row is in subscription mode (requests, not dollars billed)", good.job.status === "analysed" && r.auths.at(-1) === "Bearer ACCESS-1" && r.rows().at(-1)?.mode === "subscription");
  await r.cleanup(); }
{ const r = await rig(); const a = r.rt.access; a.chooseProvider("openai"); a.chooseMode("subscription"); await r.secrets.set(SECRET_NAMES.openaiPlan, JSON.stringify(r.record())); r.advance(3600_000 - 30_000);
  const res = await r.analyse();
  ok("plan: a token about to expire is renewed ONCE before the call, and the call uses the renewed token", res.job.status === "analysed" && r.refreshes() === 1 && r.auths.at(-1) === "Bearer ACCESS-RENEWED"); await r.cleanup(); }
{ const r = await rig({ script: () => ({ status: 429, body: { error: { code: "subscription_sharing_usage_limit_exceeded", message: "limit" } } }) }); const a = r.rt.access; a.chooseProvider("openai"); a.chooseMode("subscription"); await r.secrets.set(SECRET_NAMES.openaiPlan, JSON.stringify(r.record()));
  const res = await r.analyse(); const st = await a.state(); const msg = M.describeOpenAIState(st, new Date(T0));
  ok("plan: a plan usage limit pauses the job (rate limit), the state is 'limited' with NO reset time, and the words point to ChatGPT Usage settings", res.err?.kind === "rate_limit" && st.kind === "limited" && (st as any).resetsAt === null && msg.title === "Usage limit reached" && msg.body === "Review your plan or this app's limit in ChatGPT settings. Your jobs are paused, not lost: press Resume later." && msg.actions[0] === "open_account" && M.OPENAI_ACTION_LABELS.open_account === "Manage usage" && /^Review your plan or this app's limit in ChatGPT settings/.test(r.rt.describePause("rate_limit", { pausable: false }).body) && r.rt.describePause("rate_limit").actions[0] === "open_account"); await r.cleanup(); }
{ const r = await rig({ script: () => ({ status: 403, body: { error: { code: "subscription_sharing_user_not_eligible", message: "no" } } }) }); const a = r.rt.access; a.chooseProvider("openai"); a.chooseMode("subscription"); await r.secrets.set(SECRET_NAMES.openaiPlan, JSON.stringify(r.record())); await r.analyse();
  ok("plan: 'not eligible' becomes 'subscription refused' (a plain message, no retry loop), not a retry loop", (await a.state()).kind === "subscription_refused"); await r.cleanup(); }
{ const r = await rig(); const a = r.rt.access; a.chooseProvider("openai"); a.chooseMode("subscription"); await r.secrets.set(SECRET_NAMES.openaiPlan, JSON.stringify(r.record({ scopes: ["openid"] }))); const before = (await a.state()).kind; const res = await r.analyse();
  ok("plan: signed in but the plan permission was not granted: before any attempt the state is 'not connected'", before === "not_connected");
  ok("plan: the job pauses (auth), no model call is made, and after that failed attempt the remembered error makes the state 'expired' (connect again)", res.err?.kind === "auth" && r.auths.length === 0 && (await a.state()).kind === "expired"); await r.cleanup(); }

{ const r = await rig(); await r.secrets.set(SECRET_NAMES.openaiPlan, JSON.stringify(r.record())); const a = r.rt.access; a.chooseProvider("openai"); a.chooseMode("subscription"); const t = await testOpenAIConnection({ provider: r.rt.openaiProvider, mode: "subscription", db: r.db, now: () => new Date(T0) });
  ok("test connection: one tiny call on the cheapest model succeeds and is written to the ledger as role 'test'", t.ok === true && r.rows()[0].role === "test" && r.rows()[0].model === "gpt-6-luna" && r.srv.seen[0].body.model === "gpt-6-luna"); await r.cleanup(); }
{ const r = await rig({ script: () => ({ status: 403, body: { error: { code: "x" } } }) }); const prov = r.rt.openaiProvider;
  const t = await testOpenAIConnection({ provider: { ...prov, run: async () => ({ type: "breach", problems: ["wrong kind"] }) }, mode: "subscription" });
  ok("test connection: a credential of the wrong kind is reported as a mismatch", !t.ok && (t as any).kind === "mode_mismatch"); await r.cleanup(); }

// ---------- the words ----------
{ const states: any[] = [{ kind: "not_chosen" }, { kind: "not_connected", mode: "subscription" }, { kind: "connected", mode: "subscription", plan: null, expiresAt: null, daysLeft: null }, { kind: "expired", mode: "subscription" }, { kind: "subscription_refused", mode: "subscription" }, { kind: "account_problem", mode: "subscription", why: "billing" }, { kind: "limited", mode: "subscription", resetsAt: null }, { kind: "unknown", mode: "subscription", reason: "unreadable" }, { kind: "unknown", mode: "subscription", reason: "other" }];
  const msgs = states.map((s) => M.describeOpenAIState(s, new Date(T0))), all = JSON.stringify(msgs);
  ok("words: every state has a plain message with a title, a body and buttons that exist, and never says Claude or Anthropic", msgs.every((m) => m.title && m.body && m.actions.every((a) => a in ACTION_LABELS && a in M.OPENAI_ACTION_LABELS)) && !/Claude|Anthropic/.test(all));
  const pauses = (["auth", "rate_limit", "unavailable", "account", "timeout", "setup", "isolation", "other"] as const).flatMap((k) => [M.describeOpenAIPause(k, { now: new Date(T0),  mode: "subscription" }), M.describeOpenAIPause(k, { now: new Date(T0), mode: "subscription" })]);
  ok("words: every pause reason has a message, and none says Claude, Anthropic, a status code or a token", pauses.every((m) => m.title && m.body) && !/Claude|Anthropic|\b[45]\d\d\b|sk-|eyJ/.test(JSON.stringify(pauses)));
  const si = (["cancelled", "denied", "timeout", "plan_not_enabled", "invalid_identity", "registration_incomplete", "failed", "not_runnable", "already_running"] as const).map((reason) => M.describeOpenAISignInResult({ ok: false, reason })).concat(M.describeOpenAISignInResult({ ok: true }));
  ok("words: every sign-in outcome has a message, and there is no notice to tick", si.every((m) => m.title && m.body) && !("OPENAI_PLAN_NOTICE" in M));
  ok("words: the sign-in button says 'Continue with ChatGPT' and the usage button 'Manage usage' (OpenAI's sign-in guidelines)", M.OPENAI_ACTION_LABELS.signin === "Continue with ChatGPT" && M.OPENAI_ACTION_LABELS.reconnect === "Continue with ChatGPT" && M.OPENAI_ACTION_LABELS.open_account === "Manage usage"); }


// ---------- a job stays with the service that started it ----------
{ const r = await rig(); const a = r.rt.access; a.chooseProvider("openai"); a.chooseMode("subscription"); await r.secrets.set(SECRET_NAMES.openaiPlan, JSON.stringify(r.record())); const first = await r.analyse();
  a.chooseProvider("claude"); a.chooseMode("subscription"); const sent = r.auths.length;
  const run = await r.rt.runnerFor(priya)(first.job.dir, "coach", "verdict");
  ok("job service: a job started with OpenAI refuses a Claude call (a setup failure, nothing sent to either service), and its marker says openai", run.code === EXIT.setup && /started with openai/.test(run.log) && r.auths.length === sent && (await import("../src/access/job-service.ts")).readJobService(first.job.dir) === "openai"); await r.cleanup(); }
// ---------- this Mac's choice is not exported ----------
{ const { exportAll, importExport } = await import("../src/store/export.ts"); const { saveProfile } = await import("../src/store/profile-store.ts");
  const rt = mkdtempSync(path.join(os.tmpdir(), "cvapp-oai-imp-")), A = openDb(":memory:"), B = openDb(":memory:"); migrate(A, MIGRATIONS); migrate(B, MIGRATIONS); const NOW = new Date(T0);
  saveProfile(A, priya, NOW); setSettings(A, { "ai.provider": "openai", tone: "concise" }, NOW); mkdirSync(path.join(rt, "ja")); mkdirSync(path.join(rt, "jb"));
  await exportAll(A, path.join(rt, "ja"), path.join(rt, "e.zip"), { now: NOW }); const imp = await importExport({ zipFile: path.join(rt, "e.zip"), db: B, jobsDir: path.join(rt, "jb"), backupsDir: path.join(rt, "bk"), now: NOW, confirmReplace: true });
  ok("export: the chosen service stays on this Mac (an import does not bring them), ordinary settings do", imp.ok && getSettings(B).settings["ai.provider"] === "claude" && getSettings(B).settings.tone === "concise");
  A.close(); B.close(); rmSync(rt, { recursive: true, force: true }); }
console.log(failures === 0 ? "\nall openai-access tests passed" : `\n${failures} openai-access test(s) FAILED`);
process.exit(failures === 0 ? 0 : 1);
