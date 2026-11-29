// Phase 3g: pause, reconnect and resume, as whole stories through the REAL pipeline, the REAL runner and the access runtime, on a fake Claude, a fake login status and a fake clock.
// Each story checks the three promises: nothing starts without a connection (it PAUSES), the watcher only says "you can resume" when that is really known, and nothing ever resumes by itself.
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
const dir = path.dirname(fileURLToPath(import.meta.url));
const { openDb } = await import("../src/store/db.ts");
const { migrate } = await import("../src/store/migrate.ts");
const { MIGRATIONS } = await import("../src/store/schema.ts");
const { setSettings } = await import("../src/store/settings-store.ts");
const { MemorySecretStore } = await import("../src/store/secrets.ts");
const { createAccessRuntime } = await import("../src/access/runtime.ts");
const { parseResetsAt } = await import("../src/access/watch.ts");
const { formatWhen } = await import("../src/access/messages.ts");
const { testConnection } = await import("../src/access/connect.ts");
const { EXIT } = await import("../src/agents/errors.ts");
const PL = await import("../src/pipeline.ts");
const { profileToPersona } = await import("../src/profile.ts");
type WE = import("../src/access/watch.ts").WatchEvent;
let failures = 0;
const ok = (n: string, c: boolean) => { if (!c) failures++; console.log((c ? "PASS " : "FAIL ") + n); };
const priya = JSON.parse(readFileSync(path.join(dir, "fixtures", "profile-priya.json"), "utf8")), ctx = profileToPersona(priya, new Date());
const T0 = new Date(2026, 10, 17, 10, 0, 0).getTime();
const analysis = { company: "Acme Retail", role: "Marketing Executive", location: "Leeds", work_mode: "hybrid", salary_text: null, salary_min_gbp: null, seniority: "mid", years_required: 2, experience: { years: 8, basis: "d" }, requirements: [{ text: "r", priority: "must", rating: "strong", evidence_quote: ctx.bullets[1].text.slice(0, 60), note: "" }], constraint_checks: [], focus_id: 1, focus_note: "", fit_percent: 70, fit_note: "", verdict: "apply", strengths: [], gaps: [], unverified_needed: [], injection_suspected: false, summary: "" };

class FakeTimers { t = 0; q: { id: number; at: number; fn: () => void }[] = []; n = 0;
  setTimeout(fn: () => void, ms: number) { const id = ++this.n; this.q.push({ id, at: this.t + ms, fn }); return id; }
  clearTimeout(h: unknown) { this.q = this.q.filter((x) => x.id !== h); }
  async advance(ms: number) { const target = this.t + ms; for (;;) { const due = this.q.filter((x) => x.at <= target).sort((a, b) => a.at - b.at)[0]; if (!due) break; this.q = this.q.filter((x) => x !== due); this.t = due.at; due.fn(); for (let i = 0; i < 25; i++) await new Promise((r) => setImmediate(r)); } this.t = target; for (let i = 0; i < 10; i++) await new Promise((r) => setImmediate(r)); }
}
type Outcome = "ok" | "auth" | "server" | "badkey" | { limit: number | null };
async function rig(o: { mode: "subscription" | null; status?: object; script?: (call: number, role: string) => Outcome }) {
  const root = mkdtempSync(path.join(os.tmpdir(), "cvapp-rt-")), db = openDb(":memory:"); migrate(db, MIGRATIONS); const secrets = new MemorySecretStore(), ft = new FakeTimers();
  const clock = () => new Date(T0 + ft.t);
  const st = { out: o.status ?? { loggedIn: true, authMethod: "claude.ai", subscriptionType: "pro", loginExpiresAt: new Date(T0 + 30 * 86400_000).toISOString() } as object };
  const calls: { role: string; env: Record<string, string>; model: string; prompt: string }[] = []; let source = () => "none"; const state = { forceSource: null as string | null };
  const query = (a: { prompt: string; options: any }) => { const system = String(a.options.systemPrompt), role = /# Fit analysis/.test(system) ? "analyst" : "coach", idx = calls.length; calls.push({ role, env: a.options.env, model: a.options.model, prompt: String(a.prompt) + "\n" + String(a.options.systemPrompt) });
    const out = o.script?.(idx, role) ?? "ok", mode = "subscription";
    return (async function* () {
      yield { type: "system", subtype: "init", tools: ["StructuredOutput"], mcp_servers: [], plugins: [], skills: [], cwd: a.options.cwd, permissionMode: "default", apiKeySource: state.forceSource ?? source() };
      if (out === "ok") { yield { type: "result", subtype: "success", is_error: false, structured_output: role === "analyst" ? analysis : { message: "ok" }, total_cost_usd: 0.02, modelUsage: { m: { inputTokens: 100, outputTokens: 20 } }, errors: [] }; return; }
      if (typeof out === "object") { if (out.limit) yield { type: "rate_limit_event", rate_limit_info: { resetsAt: Math.round((T0 + ft.t + out.limit * 60_000) / 1000), status: "rejected" } }; yield { type: "assistant", error: "rate_limit" }; yield { type: "result", subtype: "success", is_error: true, api_error_status: 429, result: "limit reached", total_cost_usd: 0, modelUsage: {}, errors: [] }; throw new Error("Claude Code returned an error result: limit reached"); }
      const e = { auth: ["authentication_failed", null, "Not logged in · Please run /login"], badkey: ["authentication_failed", 401, "Invalid API key · Fix external API key"], server: ["server_error", 500, "Internal error"] }[out] as [string, number | null, string];
      yield { type: "assistant", error: e[0] }; yield { type: "result", subtype: "success", is_error: true, api_error_status: e[1], result: e[2], total_cost_usd: 0, modelUsage: {}, errors: [] };
      throw new Error("Claude Code returned an error result: " + e[2]); // the REAL program does this (seen live in 3a and 3h): the failed result comes first, then it throws
    })(); };
  const cfg = { models: { analyst: "m", writer: "m", checker: "m", coach: "m" }, agentTimeoutSeconds: 5, researchTimeoutSeconds: 5, maxAdChars: 30000 };
  const rt = createAccessRuntime({ db, secrets, statusRunner: async () => ({ code: 0, stdout: JSON.stringify(st.out), timedOut: false, failedToStart: false }), query: query as never, now: clock, timers: ft,
    base: { tone: "friendly", config: cfg, skillsDir: path.join(dir, "..", "skills"), tmpRoot: root, env: { PATH: "/usr/bin" }, now: clock } });
  if (o.mode) setSettings(db, { "claude.mode": o.mode }, clock());
  const jobsDir = path.join(root, "jobs"); mkdirSync(jobsDir);
  const pl = PL.createPipeline({ jobsDir, profile: priya, runnerFor: rt.runnerFor, renderer: {} as never, fonts: {} as never, config: { accent: "oxford", resumeProfile: "snapshot" }, now: clock });
  const analyse = async () => { const j = await pl.createJob("An ad about marketing. ".repeat(10), "text"); try { const r = await pl.analyse(j); return { job: r.job, err: null as any }; } catch (e: any) { return { job: e.job ?? j, err: e }; } };
  const resume = async () => { const j = (await pl.listJobs())[0]; try { const r = await pl.resume(j); return { job: r.job, err: null as any }; } catch (e: any) { return { job: e.job ?? j, err: e }; } };
  const rows = () => db.all<{ role: string; ok: number; error_code: number | null; mode: string; cost_usd: number }>("SELECT role, ok, error_code, mode, cost_usd FROM usage ORDER BY id");
  return { root, db, secrets, ft, st, calls, rt, pl, analyse, resume, rows, state, clock, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}
const settle = async (ft: FakeTimers) => { for (let i = 0; i < 25; i++) await new Promise((r) => setImmediate(r)); void ft; };

// ---------- S1: the sign-in ran out; the user signs in again; the watcher notices; the user presses Resume ----------
{
  const r = await rig({ mode: "subscription", status: { loggedIn: false, authMethod: "none" }, script: (i) => (i === 0 ? "auth" : "ok") });
  const first = await r.analyse();
  ok("S1 a call that says 'not logged in' PAUSES the job (kind auth, resumable, nothing lost) with the catalogue's plain note, not a failure; the call is in the ledger as a failed call (auth code)", first.err?.kind === "auth" && first.err.pausable && first.job.status === "paused" && first.job.note === "Claude needs you to sign in again." && r.rows().length === 1 && r.rows()[0].ok === 0 && r.rows()[0].error_code === EXIT.auth);
  ok("S1 the access state now reads 'expired' (Reconnect), and the message for the paused job offers Reconnect and Resume", (await r.rt.access.state()).kind === "expired" && r.rt.describePause("auth").actions.join() === "reconnect,resume");
  const events: WE[] = [], w = await r.rt.watchPause("auth", (e) => events.push(e), { screenOpen: true })!;
  await r.ft.advance(10_000);
  ok("S1 while the user has not signed in, the watcher only waits: no 'recovered', and not one extra call is made to Claude (nothing resumes by itself)", events.every((e) => e.type === "waiting") && events.length >= 2 && r.calls.length === 1);
  r.st.out = { loggedIn: true, authMethod: "claude.ai", subscriptionType: "pro", loginExpiresAt: new Date(T0 + 30 * 86400_000).toISOString() };
  await r.ft.advance(5_000);
  ok("S1 after the user signs in (the free status check changes from signed out to signed in) the watcher says 'recovered' ONCE, clears the remembered error (state connected), and STILL has made no call: the job is still paused", events.filter((e) => e.type === "recovered").length === 1 && (await r.rt.access.state()).kind === "connected" && r.calls.length === 1 && (await r.pl.listJobs())[0].status === "paused");
  await r.ft.advance(120_000); const n = events.length;
  ok("S1 once recovered the watcher stops: no more events, no more checks", events.length === n && events[events.length - 1].type === "recovered");
  const second = await r.resume();
  ok("S1 only when the USER presses Resume does the job continue: it finishes (analysed), re-running only the step that failed; the ledger now holds the failed call and the successful ones; the remembered error is gone", second.job.status === "analysed" && r.calls.length === 3 && r.rows().length === 3 && r.rows().filter((x) => x.ok === 1).length === 2 && r.rt.access.lastError() === null);
  w.stop(); r.cleanup();
}

// ---------- S2: login revoked elsewhere, the free check still says 'signed in' ----------
{
  const r = await rig({ mode: "subscription", script: (i) => (i === 0 ? "auth" : "ok") });
  await r.analyse(); const events: WE[] = [], w = await r.rt.watchPause("auth", (e) => events.push(e), { screenOpen: true })!;
  await r.ft.advance(30_000);
  ok("S2 a login revoked elsewhere (the free check keeps saying signed in) is NEVER reported as recovered on a guess: it keeps waiting", events.every((e) => e.type === "waiting") && (await r.rt.access.state()).kind === "expired");
  const t = await testConnection({ query: ((a: any) => (async function* () { yield { type: "system", subtype: "init", tools: ["StructuredOutput"], mcp_servers: [], plugins: [], skills: [], cwd: a.options.cwd, permissionMode: "default", apiKeySource: "none" }; yield { type: "result", subtype: "success", is_error: false, structured_output: { message: "ok" }, total_cost_usd: 0.001, modelUsage: {}, errors: [] }; })()) as never, mode: "subscription", env: { PATH: "/usr/bin" }, now: r.clock, tmpRoot: r.root });
  if (t.ok) r.rt.access.recordSuccess(); await w.recheck();
  ok("S2 the user presses Test connection: when it works the remembered error is cleared and the watcher says 'recovered'", t.ok && events.some((e) => e.type === "recovered") && (await r.rt.access.state()).kind === "connected");
  w.stop(); r.cleanup();
}

// ---------- S3: a usage limit with a reset time ----------
{
  const r = await rig({ mode: "subscription", script: (i) => (i === 0 ? { limit: 30 } : "ok") });
  const first = await r.analyse(), st = (await r.rt.access.state()) as { kind: string; resetsAt: string };
  const msg = r.rt.describePause("rate_limit");
  ok("S3 a usage limit pauses the job (kind rate_limit); the reset time from the rate-limit message is kept (30 minutes from now), shown to the user in plain words ('resets today at 10:30 am'), and the state is 'limited'", first.err?.kind === "rate_limit" && first.job.status === "paused" && st.kind === "limited" && Date.parse(st.resetsAt) === T0 + 30 * 60_000 + 0 && msg.body.includes(`resets ${formatWhen(new Date(T0 + 30 * 60_000), new Date(T0))}`) && /10:30 am/.test(msg.body));
  const events: WE[] = [], w = await r.rt.watchPause("rate_limit", (e) => events.push(e))!;
  await r.ft.advance(29 * 60_000);
  ok("S3 before the reset time the watcher does not poll or guess: just one 'waiting' with the time of the next look", events.length === 1 && events[0].type === "waiting" && Date.parse((events[0] as { nextCheckAt: string }).nextCheckAt) >= T0 + 30 * 60_000 && r.calls.length === 1);
  await r.ft.advance(2 * 60_000);
  ok("S3 after the reset time it says 'recovered' (the limit has lapsed, the state is usable again), still with no call made", events.some((e) => e.type === "recovered") && (await r.rt.access.state()).kind === "connected" && r.calls.length === 1);
  const second = await r.resume();
  ok("S3 Resume (pressed by the user) finishes the job", second.job.status === "analysed");
  w.stop(); r.cleanup();
  const r2 = await rig({ mode: "subscription", script: (i) => (i === 0 ? { limit: null } : "ok") }); await r2.analyse(); const ev2: WE[] = [], w2 = await r2.rt.watchPause("rate_limit", (e) => ev2.push(e))!;
  await r2.ft.advance(14 * 60_000); const early = ev2.some((e) => e.type === "recovered"); await r2.ft.advance(3 * 60_000);
  ok("S3 a limit with NO known reset time is forgotten after 15 minutes (so the app is never stuck on it): not recovered at 14, recovered after", !early && ev2.some((e) => e.type === "recovered"));
  w2.stop(); r2.cleanup();
}

// ---------- S5: an outage ----------
{
  const r = await rig({ mode: "subscription", script: (i) => (i === 0 ? "server" : "ok") });
  const first = await r.analyse();
  ok("S5 an outage pauses the job (kind unavailable) but does NOT touch the access state: the sign-in is still 'connected' (an outage is not blamed on the login or the key)", first.err?.kind === "unavailable" && first.job.status === "paused" && (await r.rt.access.state()).kind === "connected" && r.rt.access.lastError() === null && r.rows()[0].ok === 0);
  const events: WE[] = [], w = await r.rt.watchPause("unavailable", (e) => events.push(e))!; await r.ft.advance(59_000);
  ok("S5 an outage cannot be seen ending without a network call, so after a minute the watcher says 'you can try again' (can_try), NOT 'recovered', and does not retry by itself", !events.some((e) => e.type === "can_try") && (await r.ft.advance(2_000), events.some((e) => e.type === "can_try") && !events.some((e) => e.type === "recovered") && r.calls.length === 1));
  const second = await r.resume(); ok("S5 pressing Resume finishes the job", second.job.status === "analysed");
  w.stop(); r.cleanup();
}

// ---------- S6: nothing is connected yet: always a PAUSE with the sign-in message ----------
{
  const cases: [string, Parameters<typeof rig>[0], ((r: Awaited<ReturnType<typeof rig>>) => void) | null][] = [
    ["no way to connect chosen", { mode: null }, null],
  ];
  for (const [name, opts, tweak] of cases) {
    const r = await rig(opts); tweak?.(r); const res = await r.analyse();
    ok(`S6 ${name}: the job PAUSES (kind auth, resumable) with the sign-in message, Claude is never called, nothing is recorded in the ledger`, res.err?.kind === "auth" && res.err.pausable && res.job.status === "paused" && r.calls.length === 0 && r.rows().length === 0 && /call not started/.test(res.err.message));
    r.cleanup();
  }
}

// ---------- the watcher can never resume anything; reset-time reading; timers ----------
{
  const src = readFileSync(path.join(dir, "..", "src", "access", "watch.ts"), "utf8");
  ok("the watcher cannot resume a job: its code never imports or mentions the pipeline, a job or a runner (only events come out)", !/pipeline|resume\(|\.analyse|\.build|createSdkRunner|import .*runner/i.test(src.replace(/\/\/.*$/gm, "")));
  const iso = "2026-11-17T12:30:00.000Z", sec = Date.parse(iso) / 1000;
  ok("reset-time reading: an ISO string, epoch seconds, epoch milliseconds, a numeric string, and several field names are all read; nothing else (text, 0, negative, year 1970 or 3000, missing, not an object) is guessed", parseResetsAt({ resetsAt: iso }) === iso && parseResetsAt({ resets_at: sec }) === iso && parseResetsAt({ resetAt: sec * 1000 }) === iso && parseResetsAt({ reset_at: String(sec) }) === iso && [null, undefined, "x", 5, {}, { resetsAt: "soon" }, { resetsAt: 0 }, { resetsAt: -5 }, { resetsAt: 5 }, { resetsAt: 32503680000 * 1000 }, { resetsAt: {} }, { reset: "" }].every((x) => parseResetsAt(x) === null));
  const r = await rig({ mode: "subscription", status: { loggedIn: false, authMethod: "none" }, script: (i) => (i === 0 ? "auth" : "ok") }); await r.analyse();
  const slowEv: WE[] = [], fastEv: WE[] = [], ws = await r.rt.watchPause("auth", (e) => slowEv.push(e), { screenOpen: false })!, wf = await r.rt.watchPause("auth", (e) => fastEv.push(e), { screenOpen: true })!;
  const gap = (ev: WE[]) => { const w = ev.find((e) => e.type === "waiting") as { nextCheckAt: string }; return Date.parse(w.nextCheckAt) - T0; };
  ok("while the sign-in screen is open the watcher looks every 3 seconds, otherwise every 60 seconds (and the screen can tell it when it opens)", gap(fastEv) === 3000 && gap(slowEv) === 60_000);
  ws.setScreenOpen(true); await r.ft.advance(60_000); const sw = slowEv.filter((e) => e.type === "waiting").map((e) => Date.parse((e as { nextCheckAt: string }).nextCheckAt) - T0);
  ok("after setScreenOpen(true) the slow watcher switches to the fast rhythm at its next look", sw.length >= 2 && sw[1] - 60_000 === 3000);
  ws.stop(); wf.stop(); const before = fastEv.length + slowEv.length; await r.ft.advance(300_000);
  ok("a stopped watcher makes no further checks and sends no further events", fastEv.length + slowEv.length === before && r.ft.q.length === 0);
  r.cleanup();
  const rr = await rig({ mode: "subscription" }); await rr.analyse();
  ok("kinds that cannot be watched (setup, isolation, other) give no watcher; a failing handler in the screen never breaks the watcher", rr.rt.watchPause("setup", () => undefined) === null && rr.rt.watchPause("isolation", () => undefined) === null && rr.rt.watchPause("other", () => undefined) === null);
  const bad = await rr.rt.watchPause("account", () => { throw new Error("UI exploded"); })!; bad.stop(); rr.cleanup();
}
{ // the job-ad check is a model call too: the person's own links never reach it
  const r = await rig({ mode: "subscription" }), ad = "We are hiring a marketing lead. Apply via github.com/example-person or https://portfolio.example.test/jobs. " + "More text. ".repeat(30);
  await r.rt.checkAd(ad, { github: "github.com/example-person", website: "https://portfolio.example.test/" });
  const sent = r.calls.map((c) => c.prompt).join("\n");
  ok("privacy: the job-ad check sends the ad but not the person's saved GitHub or website link", r.calls.length >= 1 && sent.includes("We are hiring a marketing lead") && !/example-person|portfolio\.example\.test/.test(sent) && sent.includes("[link]")); r.cleanup();
}
{ // the job-ad check carries none of the person's six hard facts
  const r = await rig({ mode: "subscription" }), mine = "Hi Jordan Testwright, write to jordan.testwright@example.com or call 07700 900123. I am at linkedin.com/in/jordan-testwright-example, github.com/jordan-tw and jordan-tw.example.dev.", ad = "We are hiring a marketing lead. Apply via careers.acme.example. " + mine + " " + "More text. ".repeat(30);
  await r.rt.checkAd(ad, { name: "Jordan Testwright", email: "jordan.testwright@example.com", phone: "+44 7700 900123", linkedin: "linkedin.com/in/jordan-testwright-example", github: "github.com/jordan-tw", website: "https://jordan-tw.example.dev/" });
  const sent = r.calls.map((c) => c.prompt).join("\n");
  ok("privacy (all six): the job-ad check sends the ad (and an employer's address) but none of the person's name, email, phone, LinkedIn, GitHub or website", r.calls.length >= 1 && sent.includes("We are hiring a marketing lead") && sent.includes("careers.acme.example") && !/Jordan|Testwright|testwright@|7700 900123|jordan-tw/i.test(sent)); r.cleanup();
}
{ // round 2 through the job-ad check
  const r = await rig({ mode: "subscription" }), ad = "We are hiring a marketing lead. Name: Willow\nCandidate: Will Youngman\nFrom: will.other@another.example.test\nName: Will\nHi Will, ok\nReference 2025 07700 900123\nThanks, Will. " + "More text. ".repeat(30);
  await r.rt.checkAd(ad, { name: "Will Young", email: "rhea@example.test", phone: "+44 7700 900123" }); const sent = r.calls.map((c) => c.prompt).join("\n");
  ok("round 2 (job-ad check): longer words and other people's addresses stay whole; the person's own name field, greeting, sign-off and number in a longer digit run are masked", ["Name: Willow", "Candidate: Will Youngman", "From: will.other@another.example.test"].every((x) => sent.includes(x)) && sent.includes("Name: [name]") && sent.includes("Hi [name], ok") && sent.includes("Reference 2025 [phone]") && sent.includes("Thanks, [name].")); r.cleanup();
}
{ // the REAL wiring: the runtime masks the union of the current details and the identity history (every value ever saved) on the job-ad check and on the pipeline's calls
  const r = await rig({ mode: "subscription" }), { saveProfile } = await import("../src/store/profile-store.ts"), A = JSON.parse(JSON.stringify(priya)), B = JSON.parse(JSON.stringify(priya)); A.identity.email = "alex.old@example.org"; B.identity.email = "alex.new@example.org";
  saveProfile(r.db, A, new Date(T0)); saveProfile(r.db, B, new Date(T0 + 1000));
  const ad = "We are hiring a marketing lead in Leeds. Recruiter: alex.old@example.org / alex.new@example.org. ".repeat(10); r.calls.length = 0;
  await r.rt.checkAd(ad, { name: B.identity.name, email: B.identity.email }); const j = await r.pl.createJob(ad, "text"); try { await r.pl.analyse(j); } catch { /* only the payloads matter here */ }
  const sent = (r.calls as unknown as { prompt: string }[]).map((c) => c.prompt).join("\n");
  ok("identity history (real wiring): the job-ad check and the pipeline's analysis, after the saved email changed, carry neither the old nor the current email", r.calls.length >= 2 && !/alex\.(old|new)@example\.org/.test(sent) && sent.includes("[email]")); r.cleanup();
}
{ // FAIL CLOSED: a privacy list that cannot be read is not an empty list: nothing is sent to any model
  const r = await rig({ mode: "subscription" }), { saveProfile } = await import("../src/store/profile-store.ts"); saveProfile(r.db, priya, new Date(T0));
  const realAll = r.db.all.bind(r.db); (r.db as { all: unknown }).all = (sql: string, ...p: never[]) => { if (/identity_history/.test(sql)) throw new Error("database is locked"); return (realAll as (s: string, ...a: unknown[]) => unknown)(sql, ...p); };
  r.calls.length = 0; const ad = "We are hiring a marketing lead. Recruiter: someone@example.org. ".repeat(10);
  const gate = await r.rt.checkAd(ad, { name: "X Y", email: "x@example.org" }); const j = await r.pl.createJob(ad, "text"); let err: unknown = null; try { await r.pl.analyse(j); } catch (e) { err = e; }
  ok("fail closed: with the privacy list unreadable, the job-ad check and the analysis send NOTHING (zero model calls) and say why", r.calls.length === 0 && gate.verdict === "unsure" && /privacy list/.test(String((gate as { why?: string }).why)) && err !== null);
  (r.db as { all: unknown }).all = realAll; r.calls.length = 0; await r.rt.checkAd(ad, { name: "X Y", email: "x@example.org" });
  ok("fail closed: once the list can be read again, calls go out as normal", r.calls.length >= 1); r.cleanup();
  // a transient read error is retried: the call goes out (masked); a table that is GONE is never re-made from the profile (the values it held cannot be inferred): every send is blocked
  const r2 = await rig({ mode: "subscription" }); let flaky = 1; const ra = r2.db.all.bind(r2.db); (r2.db as { all: unknown }).all = (sql: string, ...p: never[]) => { if (/identity_history/.test(sql) && flaky-- > 0) throw new Error("database is busy"); return (ra as (s: string, ...a: unknown[]) => unknown)(sql, ...p); };
  r2.calls.length = 0; await r2.rt.checkAd(ad, { name: "X Y", email: "x@example.org" });
  ok("fail closed: a transient read error is retried and the call then goes out", r2.calls.length >= 1); (r2.db as { all: unknown }).all = ra; r2.calls.length = 0;
  const { saveProfile: save2 } = await import("../src/store/profile-store.ts"); r2.db.run("INSERT OR IGNORE INTO identity_history(kind, value, first_seen) VALUES ('phone', '447700900123', 't')"); r2.db.exec("DROP TABLE identity_history");
  const gate2 = await r2.rt.checkAd(ad, { name: "X Y", email: "x@example.org" }); const sres = save2(r2.db, priya, new Date(T0 + 5000)), saved = sres.ok;
  const j2 = await r2.pl.createJob(ad, "text"); let err2: unknown = null; try { await r2.pl.analyse(j2); } catch (e) { err2 = e; }
  ok("fail closed: with the table gone (a deleted number cannot be inferred), nothing is sent and the table is NOT re-created from the profile (a save fails instead)", r2.calls.length === 0 && gate2.verdict === "unsure" && /privacy list/.test(String((gate2 as { why?: string }).why)) && err2 !== null && !saved && /privacy list can't be read/.test(JSON.stringify(sres)) && r2.db.all("SELECT name FROM sqlite_master WHERE name = 'identity_history'").length === 0); r2.cleanup();
}
{ // round 6 through the REAL ad check: saved URLs with ?query / #fragment, "Will Young Jr." in prose, an email followed by "-other", sign-offs after body text
  const r = await rig({ mode: "subscription" }), own = { name: "Will Young", email: "will@example.test", linkedin: "linkedin.com/in/will-young-x", github: "github.com/willy", website: "https://willy.example.dev/" };
  const ad = ["We are hiring a marketing lead in Leeds. Our recruiter Will Young Jr. will call you, or ask Will Young, Sr. today.",
    "Profiles: https://github.com/willy?tab=repositories and https://www.linkedin.com/in/will-young-x/?trk=public_profile and github.com/willy#about and https://willy.example.dev/work?x=1#top.",
    "Mail will@example.test-other is someone else, but will@example.test, is the recruiter. Please call tomorrow. Thanks, Will. More text follows here.", "Thanks! Will 2026 intake applications are now open. Best, Will", "More text about marketing. ".repeat(20)].join("\n");
  await r.rt.checkAd(ad, own); const sent = r.calls.map((c) => c.prompt).join("\n");
  ok("round 6 (ad check): query/fragment links, 'Will Young Jr.' / 'Will Young, Sr.', the email, and sign-offs after body text are masked; 'will@example.test-other' stays whole and 'Thanks! Will 2026 intake' stays", r.calls.length >= 1 && !/tab=repositories|trk=public|#about|work\?x=1|willy|will-young-x/.test(sent) && !/Will Young/.test(sent) && sent.includes("will@example.test-other") && !sent.includes("[email]-other") && sent.includes("Thanks! Will 2026 intake") && /Thanks, \[name\]\./.test(sent) && /Best, \[name\]/.test(sent) && /\[name\]\. will call/.test(sent) && /\[name\]\./.test(sent)); r.cleanup();
}
{ // round 7: a saved URL WITH its own ?query / #fragment is masked in every form, from the current details and from the history (after it was removed from the profile)
  const r = await rig({ mode: "subscription" }), { saveProfile } = await import("../src/store/profile-store.ts"), P = JSON.parse(JSON.stringify(priya));
  P.identity.github = "https://github.com/willow?tab=repositories"; P.identity.linkedin = "https://linkedin.com/in/willow#about"; P.identity.website = "https://willow.example.dev/work/?ref=cv#top";
  const first = saveProfile(r.db, P, new Date(T0)); saveProfile(r.db, priya, new Date(T0 + 1000)); // the links are removed again: only the history remembers them
  const ad = "We are hiring a marketing lead. Profiles: https://github.com/willow?tab=repositories | https://linkedin.com/in/willow#about | https://willow.example.dev/work/?ref=cv#top | github.com/willow | www.linkedin.com/in/willow/ | https://github.com/willow-other. ".repeat(6);
  r.calls.length = 0; await r.rt.checkAd(ad, {}); const j = await r.pl.createJob(ad, "text"); try { await r.pl.analyse(j); } catch { /* only the payloads matter */ }
  const sent = r.calls.map((c) => c.prompt).join("\n");
  ok("round 7: saved URLs WITH their own query/fragment (GitHub, LinkedIn, website) and their bare forms are masked in the ad check and the Analyst payload, from the history; another handle (willow-other) stays", first.ok && r.calls.length >= 2 && !/github\.com\/willow(?!-other)|linkedin\.com\/in\/willow|willow\.example\.dev|tab=repositories|#about|ref=cv/.test(sent) && sent.includes("github.com/willow-other")); r.cleanup();
}
{ // round 8: a value an OLDER build stored at any length stays protected through shortening, removal, restart (seeding), backup and export round trips
  const { saveProfile, loadProfile } = await import("../src/store/profile-store.ts"), V = await import("../src/profile-v2.ts"), IH = await import("../src/store/identity-history.ts"), { maskOwnFacts } = await import("../src/persona.ts");
  const LONG = "https://legacy.example.org/" + "a".repeat(2100), legacyDoc = () => { const P = JSON.parse(JSON.stringify(priya)); P.identity.website = LONG; return JSON.stringify(V.migrateV1ToV2(P, new Date(T0).toISOString())); };
  for (const seeded of [true, false]) {
    const r = await rig({ mode: "subscription" }); r.db.run("INSERT INTO profile(id, doc, profile_format, updated_at) VALUES (1, ?, 3, ?)", legacyDoc(), new Date(T0).toISOString());
    if (seeded) IH.recordStoredProfile(r.db, new Date(T0)); // start-up seeding
    const ld = loadProfile(r.db) as { profile: typeof priya }, sameSave = saveProfile(r.db, ld.profile, new Date(T0 + 1000));
    const short = JSON.parse(JSON.stringify(ld.profile)); short.identity.website = "https://short.example.dev/"; const shortened = saveProfile(r.db, short, new Date(T0 + 2000));
    const ad = ("We are hiring a marketing lead. See " + LONG + " and also https://short.example.dev/ for more. ").repeat(4); r.calls.length = 0;
    await r.rt.checkAd(ad, {}); const j = await r.pl.createJob(ad, "text"); try { await r.pl.analyse(j); } catch { /* only the payloads matter */ }
    const sent = r.calls.map((c) => c.prompt).join("\n");
    ok(`legacy over-limit value (${seeded ? "seeded at start-up" : "kept when the edit replaces it"}): the unchanged save is refused, the shortened save works, and then the ad check and the Analyst payload carry neither the original long URL nor the new one`, !sameSave.ok && shortened.ok && r.calls.length >= 2 && !sent.includes("legacy.example.org") && !sent.includes("short.example.dev") && sent.includes("[link]"));
    const bk = await (await import("../src/store/backup.ts")).createBackup(r.db, path.join(r.root, "BK"), { reason: "daily", now: new Date(T0 + 3000) }); if (!bk.ok || !("file" in bk)) throw new Error("backup failed");
    const d2 = (await import("../src/store/db.ts")).openDb(":memory:"); (await import("../src/store/migrate.ts")).migrate(d2, (await import("../src/store/schema.ts")).MIGRATIONS); const rs = await (await import("../src/store/backup.ts")).restoreBackup(d2, path.join(r.root, "BK"), bk.file);
    ok(`legacy over-limit value (${seeded ? "seeded" : "replaced"}): it survives a backup and restore (the restored list still masks the original long URL)`, rs.ok && maskOwnFacts("see " + LONG + " now", IH.loadHistory(d2)) === "see [link] now"); r.cleanup();
  }
}
{ // masking happens BEFORE the ad sample / maxAdChars cut: a private value cut in half by the cut must not leak its beginning
  const r = await rig({ mode: "subscription" }), ad = "We are hiring a marketing lead. ".repeat(93) + "Write to alex.cut@example.org for details. More text follows. ".repeat(3); r.calls.length = 0;
  await r.rt.checkAd(ad, { email: "alex.cut@example.org" }); const sent = r.calls.map((c) => c.prompt).join("\n");
  ok("masking before the cut: an email straddling the 3,000-character ad sample boundary leaves no fragment in the ad check", r.calls.length >= 1 && ad.indexOf("alex.cut@example.org") < 3000 && ad.indexOf("alex.cut@example.org") + 20 > 3000 && !/alex\.cut|@example\.org/.test(sent) && sent.includes("[email]")); r.cleanup();
}
{ // round 9: a list that is readable but KNOWN INCOMPLETE stops every send (the same privacy-list message) until the value is protected
  const IH = await import("../src/store/identity-history.ts"), { writeFileSync: wf, mkdirSync: mk } = await import("node:fs");
  const r = await rig({ mode: "subscription" }), jd = path.join(r.root, "jobs2", "2026-01-01-x"); mk(jd, { recursive: true });
  wf(path.join(jd, "profile-snapshot.json"), JSON.stringify({ identity: { name: "Old Name", website: "https://x.example.org/" + "b".repeat(100_100) } }));
  const before = IH.isIncomplete(r.db); await IH.seedFromJobs(r.db, path.join(r.root, "jobs2"), new Date(T0)); const after = IH.isIncomplete(r.db);
  r.calls.length = 0; const gate = await r.rt.checkAd("We are hiring a marketing lead. " + "More text. ".repeat(30), {}), j = await r.pl.createJob("An ad about marketing. ".repeat(10), "text"); let blocked = ""; try { await r.pl.analyse(j); } catch (e: any) { blocked = String(e?.message ?? e); }
  const mask = await r.rt.maskFor(priya);
  ok("round 9 fail closed: a job snapshot with a value over the cap flags the list incomplete, and the ad check, the Analyst and the masker make no call / give nothing", !before && after && r.calls.length === 0 && gate.verdict === "unsure" && /privacy list/.test(gate.why ?? "") && mask === null);
  IH.clearIncomplete(r.db); const fine = await r.rt.maskFor(priya); ok("round 9 fail closed: once nothing is outstanding the sends work again", !IH.isIncomplete(r.db) && typeof fine === "function"); void blocked; r.cleanup();
}
console.log(failures === 0 ? "\nall runtime tests passed" : `\n${failures} runtime test(s) FAILED`);
process.exit(failures === 0 ? 0 : 1);
