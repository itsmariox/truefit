// Phase 3e: the durable usage ledger, the monthly spend cap with its pause, and "Test connection" / API-key validation. Fakes only: no Claude call, no real key.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
const dir = path.dirname(fileURLToPath(import.meta.url));
const { openDb } = await import("../src/store/db.ts");
const { migrate } = await import("../src/store/migrate.ts");
const { MIGRATIONS } = await import("../src/store/schema.ts");
const { getSettings, setSettings } = await import("../src/store/settings-store.ts");
const L = await import("../src/access/ledger.ts");
const C = await import("../src/access/connect.ts");
const { createAccess } = await import("../src/access/access.ts");
const { createSdkRunner } = await import("../src/agents/runner.ts");
const { EXIT, PAUSABLE } = await import("../src/agents/errors.ts");
const { MemorySecretStore, SECRET_NAMES } = await import("../src/store/secrets.ts");
const D = await import("../src/store/delete.ts");
const X = await import("../src/store/export.ts");
const { saveProfile } = await import("../src/store/profile-store.ts");
const { openStore, JOBS_DIR, BACKUPS_DIR } = await import("../src/store/open.ts");
const PL = await import("../src/pipeline.ts");
const { profileToPersona } = await import("../src/profile.ts");
let failures = 0;
const ok = (n: string, c: boolean) => { if (!c) failures++; console.log((c ? "PASS " : "FAIL ") + n); };
const priya = JSON.parse(readFileSync(path.join(dir, "fixtures", "profile-priya.json"), "utf8")), ctx = profileToPersona(priya, new Date());
const L0 = (y: number, m: number, d: number, h = 12) => new Date(y, m - 1, d, h, 0, 0); // local time: "this month" is the Mac's calendar month
const NOW = L0(2026, 11, 17), db0 = () => { const d = openDb(":memory:"); migrate(d, MIGRATIONS); return d; };
const rec = (db: ReturnType<typeof db0>, at: Date, provider: "claude" | "openai" = "claude", extra: object = {}) => L.recordUsage(db, { at: at.toISOString(), role: "analyst", model: "m", mode: "subscription", provider, ok: true, ...extra });


// ---------- migration 5: which service made each call ----------
{
  const d = openDb(":memory:"); migrate(d, MIGRATIONS.slice(0, 4)); d.run("INSERT INTO usage(at, role, mode, cost_usd, ok) VALUES (?, 'analyst', 'apiKey', 1.5, 1)", NOW.toISOString());
  migrate(d, MIGRATIONS, { beforeMigrate: () => undefined });
  ok("migration 5: calls recorded before it are Claude calls (the only service there was) and stay in the counts", d.get<{ p: string }>("SELECT provider AS p FROM usage")!.p === "claude" && L.usageSummary(d, NOW).thisMonth.claude === 1);
  L.recordUsage(d, { at: NOW.toISOString(), role: "analyst", mode: "subscription", provider: "openai", ok: true }); L.recordUsage(d, { at: NOW.toISOString(), role: "analyst", mode: "subscription", provider: "openai", ok: false });
  const u = L.usageSummary(d, NOW);
  ok("usage by service: Claude and ChatGPT requests are counted apart, this month and in all", u.thisMonth.claude === 1 && u.thisMonth.openai === 2 && u.allTime.claude === 1 && u.allTime.openai === 2 && !JSON.stringify(u).includes("usd"));
  const M = await import("../src/access/messages.ts");
  ok("usage lines: only counts, one line per service that was used", M.usageLines(u).join("|") === "Claude, this month: 1 request|ChatGPT, this month: 2 requests");
  d.close();
}

// ---------- migration 4 ----------
{
  const d1 = openDb(":memory:"); migrate(d1, MIGRATIONS.slice(0, 3)); setSettings(d1, { tone: "concise" }, NOW); d1.run("INSERT INTO jobs(folder,status,source,created,updated) VALUES ('j','built','text','a','b')");
  const r = migrate(d1, MIGRATIONS, { beforeMigrate: () => undefined });
  const cols = d1.all<{ name: string }>("SELECT name FROM pragma_table_info('usage')").map((c) => c.name);
  ok("migration 4 on a version-3 database keeps everything and adds the usage table, which has no column that could hold text of an ad, a CV, a profile or a secret", r.from === 3 && getSettings(d1).settings.tone === "concise" && d1.all("SELECT * FROM jobs").length === 1 && cols.join() === "id,at,job,role,model,mode,input_tokens,output_tokens,cost_usd,ok,error_code,ms,provider" && !cols.some((c) => /text|prompt|secret|password|api_?key|cv_|ad_|profile|^name$/i.test(c)));
  ok("the database refuses a negative cost and an 'ok' flag that is not 0 or 1", (() => { let a = false, b = false; try { d1.run("INSERT INTO usage(at,role,cost_usd,ok) VALUES ('a','r',-1,1)"); } catch { a = true; } try { d1.run("INSERT INTO usage(at,role,cost_usd,ok) VALUES ('a','r',1,2)"); } catch { b = true; } return a && b; })());
  d1.close();
}

// ---------- recording ----------
{
  const db = db0();
  rec(db, NOW); L.recordUsage(db, { at: NOW.toISOString(), role: "writer", costUsd: -5, inTokens: NaN, outTokens: 12.7, ok: false, errorCode: 3 }); L.recordUsage(db, { at: NOW.toISOString(), role: "x", costUsd: Number.NaN, ok: true });
  const rows = db.all<{ cost_usd: number; input_tokens: number; output_tokens: number; ok: number; error_code: number | null }>("SELECT * FROM usage ORDER BY id");
  ok("recording: failed calls are recorded too (ok 0 with their error code and cost 0); a negative or NaN cost becomes 0 and a bad token count becomes 0, never an error or a negative total", rows.length === 3 && rows[1].ok === 0 && rows[1].error_code === 3 && rows[1].cost_usd === 0 && rows[1].input_tokens === 0 && rows[1].output_tokens === 13 && rows[2].cost_usd === 0 && rows[0].ok === 1);
  db.close();
}

// ---------- the month and the totals ----------
{
  const db = db0();
  rec(db, L0(2026, 10, 31, 23)); rec(db, L0(2026, 11, 1, 0)); rec(db, L0(2026, 11, 17)); rec(db, L0(2026, 11, 30, 23)); rec(db, L0(2026, 12, 1, 0)); rec(db, L0(2026, 11, 17), "openai"); rec(db, L0(2026, 11, 2), "openai");
  const u = L.usageSummary(db, NOW);
  ok("'this month' is the calendar month of the Mac's own time zone: a call a minute before midnight at the month's end belongs to the old month, one at midnight to the new", u.thisMonth.claude === 3 && u.allTime.claude === 5);
  ok("each service has its own count, this month and in all", u.thisMonth.openai === 2 && u.allTime.openai === 2);
  db.close();
}

// ---------- the runner: records every started call ----------
{
  const root = mkdtempSync(path.join(os.tmpdir(), "cvapp-led-")), cfg = { models: { analyst: "model-a", writer: "m", checker: "m", coach: "m" }, agentTimeoutSeconds: 1, researchTimeoutSeconds: 1, maxAdChars: 30000 };
  const db = db0();
  let started = 0;
  const mkq = (kind: "ok" | "error" | "hang" | "throw", cost = 0.0123) => (a: { options: { cwd: string; abortController: AbortController } }) => (started++, (async function* () {
    yield { type: "system", subtype: "init", tools: ["StructuredOutput"], mcp_servers: [], plugins: [], skills: [], cwd: a.options.cwd, permissionMode: "default", apiKeySource: "none" };
    if (kind === "hang") await new Promise((_, rej) => a.options.abortController.signal.addEventListener("abort", () => rej(new Error("aborted")))); // like the real SDK: an abort ends the stream
    if (kind === "throw") throw new Error("connection reset while talking to sk-ant-LEDGERCANARYKEY");
    if (kind === "error") { yield { type: "assistant", error: "authentication_failed" }; yield { type: "result", subtype: "success", is_error: true, api_error_status: 401, total_cost_usd: 0, modelUsage: {}, errors: [] }; throw new Error("Claude Code returned an error result: Invalid API key"); } // the REAL program throws after a failed result
    yield { type: "result", subtype: "success", is_error: false, structured_output: { x: 1 }, total_cost_usd: cost, modelUsage: { "model-a": { inputTokens: 1000, outputTokens: 200, cacheReadInputTokens: 300 } }, errors: [] };
  })());
  const job = () => { const j = mkdtempSync(path.join(root, "job-")); writeFileSync(path.join(j, "ad.md"), "An ad about marketing and a SECRETADTEXT canary. ".repeat(6)); return j; };
  const mkRunner = (q: unknown) => createSdkRunner({ profile: priya, tone: "friendly", config: cfg, skillsDir: path.join(dir, "..", "skills"), query: q as never, tmpRoot: root, env: { PATH: "/usr/bin" }, mode: "subscription", now: () => NOW,
    onUsage: (r) => L.recordUsage(db, r) });
  const okRes = await mkRunner(mkq("ok"))(job(), "analyst"), errRes = await mkRunner(mkq("error"))(job(), "analyst"), thrown = await mkRunner(mkq("throw"))(job(), "analyst"), hung = await mkRunner(mkq("hang"))(job(), "analyst");
  const rows = db.all<{ role: string; model: string; mode: string; input_tokens: number; output_tokens: number; cost_usd: number; ok: number; error_code: number | null; job: string }>("SELECT * FROM usage ORDER BY id");
  ok("the runner writes ONE ledger row per started call, whatever happened: the success (cost, input incl. cache reads, output, model, mode), the refused sign-in (ok 0, auth code), the dropped connection and the timeout", okRes.code === EXIT.ok && rows.length === 4 && rows[0].cost_usd === 0.0123 && rows[0].input_tokens === 1300 && rows[0].output_tokens === 200 && rows[0].model === "model-a" && rows[0].mode === "subscription" && rows[0].ok === 1 && rows[1].ok === 0 && rows[1].error_code === EXIT.auth && rows[2].ok === 0 && rows[3].ok === 0 && rows[3].error_code === EXIT.timeout && errRes.code === EXIT.auth && thrown.code !== EXIT.ok && hung.code === EXIT.timeout);
  ok("the ledger rows hold only numbers and names: no ad text, no key, no error text, whatever the call printed", !JSON.stringify(rows).includes("SECRETADT") && !JSON.stringify(rows).includes("CANARY") && !JSON.stringify(rows).includes("reset"));
  db.close(); rmSync(root, { recursive: true, force: true });
}

// ---------- Test connection ----------
{
  const root = mkdtempSync(path.join(os.tmpdir(), "cvapp-tc-")), db = db0();
  let calls = 0, lastOptions: any = null;
  const mkq = (o: { source?: string; kind?: "ok" | "badkey" | "model" | "server" | "limit"; cost?: number } = {}) => (a: { options: any }) => (calls++, lastOptions = a.options, (async function* () {
    yield { type: "system", subtype: "init", tools: ["StructuredOutput"], mcp_servers: [], plugins: [], skills: [], cwd: a.options.cwd, permissionMode: "default", apiKeySource: o.source ?? "none" };
    const k = o.kind ?? "ok";
    if (k === "ok") yield { type: "result", subtype: "success", is_error: false, structured_output: { message: "ok" }, total_cost_usd: o.cost ?? 0.0004, modelUsage: {}, errors: [] };
    else { const err = { badkey: "authentication_failed", model: "model_not_found", server: "server_error", limit: "rate_limit" }[k]; const text = { badkey: "Invalid API key · Fix external API key", model: "There's an issue with the selected model", server: "Internal error", limit: "limit reached" }[k]; yield { type: "assistant", error: err }; yield { type: "result", subtype: "success", is_error: true, api_error_status: { badkey: 401, model: 404, server: 500, limit: 429 }[k], result: text, total_cost_usd: 0, modelUsage: {}, errors: [] }; throw new Error("Claude Code returned an error result: " + text); } // the REAL program throws after a failed result
  })());
  const base = { env: { PATH: "/usr/bin" }, db, now: () => NOW, tmpRoot: root };
  const good = await C.testConnection({ ...base, query: mkq() as never, mode: "subscription" });
  ok("Test connection: one tiny call on the cheapest model with the isolated options (no tools, no MCP); on success it returns the cost and time and writes ONE ledger row (mode subscription)", good.ok && calls === 1 && lastOptions.model === C.VALIDATION_MODEL && lastOptions.tools.length === 0 && Object.keys(lastOptions.mcpServers).length === 0 && db.all("SELECT * FROM usage WHERE role='test' AND mode='subscription' AND ok=1").length === 1);
  const bad = await C.testConnection({ ...base, query: mkq({ kind: "badkey" }) as never, mode: "subscription" });
  ok("a refused sign-in is an ACCESS failure with the state expired (from the real 3a shapes) and a failed row in the ledger", !bad.ok && bad.kind === "access" && bad.state?.kind === "expired" && db.all("SELECT * FROM usage WHERE role='test' AND ok=0").length === 1);
  const lim = await C.testConnection({ ...base, query: mkq({ kind: "limit" }) as never, mode: "subscription" }), srv = await C.testConnection({ ...base, query: mkq({ kind: "server" }) as never, mode: "subscription" }), mdl = await C.testConnection({ ...base, query: mkq({ kind: "model" }) as never, mode: "subscription" });
  ok("a usage limit is 'access/limited'; an outage is 'unreachable' (NOT an access problem, so the sign-in is not blamed); a missing model is 'other'", !lim.ok && lim.state?.kind === "limited" && !srv.ok && srv.kind === "unreachable" && !srv.state && !mdl.ok && mdl.kind === "other" && !mdl.state);
  const c0 = calls, withKey = await C.testConnection({ ...base, env: { PATH: "/usr/bin" }, query: mkq() as never, mode: "subscription" });
  ok("a normal test runs once; the program is never started when a key is in the environment (checked by the preflight rule in access.test)", withKey.ok && calls === c0 + 1);
  const mm = await C.testConnection({ ...base, query: mkq({ source: "ANTHROPIC_API_KEY" }) as never, mode: "subscription" });
  ok("the mode check applies at the first message: a session that says it used a key is reported as mode_mismatch, not as a success", !mm.ok && mm.kind === "mode_mismatch");
  ok("no key, token or ad text appears in any result", !JSON.stringify([good, bad, lim, srv, mdl, mm]).includes("sk-ant"));
  db.close(); rmSync(root, { recursive: true, force: true });
}

// ---------- the ledger survives deleting jobs and importing; it is not exported or backed up; delete-everything removes it ----------
{
  const root = mkdtempSync(path.join(os.tmpdir(), "cvapp-lsv-")), dataDir = path.join(root, "x", "CVApp");
  const o = await openStore(dataDir, { now: NOW }); if (o.status !== "ok") throw new Error("setup"); const db = o.db, jobsDir = path.join(dataDir, JOBS_DIR); mkdirSync(jobsDir);
  saveProfile(db, priya, NOW); const jd = path.join(jobsDir, "job-1"); mkdirSync(jd); await PL.saveStateFile({ id: "i1", dir: jd, status: "built", created: NOW.toISOString(), updated: NOW.toISOString(), source: "text", company: "C" } as never, NOW);
  rec(db, NOW, "claude", { job: "job-1" }); rec(db, NOW, "openai");
  const del = await D.deleteJobsAndCvs(db, jobsDir, { confirmed: true, tmpDir: path.join(root, "t") });
  ok("'Delete jobs and CVs' leaves the usage counts alone (it is the user's own record, not job data): the counts are unchanged", del.ok && L.usageSummary(db, NOW).thisMonth.claude === 1 && L.usageSummary(db, NOW).thisMonth.openai === 1);
  const zip = path.join(root, "e.zip"), ex = await X.exportAll(db, jobsDir, zip, { now: NOW });
  const { unzipSync, strFromU8 } = await import("fflate"); const z = unzipSync(new Uint8Array(readFileSync(zip)));
  ok("the export carries no usage figures", ex.ok && !Object.values(z).some((b) => /usage|cost_usd/i.test(strFromU8(b).slice(0, 5000))));
  const imp = await X.importExport({ zipFile: zip, db, jobsDir, backupsDir: path.join(dataDir, BACKUPS_DIR), now: NOW, confirmReplace: true });
  ok("importing an export does not reset or alter the usage counts", imp.ok && L.usageSummary(db, NOW).thisMonth.claude === 1);
  const { listBackups } = await import("../src/store/backup.ts"); const bl = await listBackups(path.join(dataDir, BACKUPS_DIR));
  ok("backups carry the profile and settings only, never the usage ledger", bl.length >= 1 && !readdirSync(path.join(dataDir, BACKUPS_DIR)).some((f) => /usage|cost_usd/.test(readFileSync(path.join(dataDir, BACKUPS_DIR, f), "utf8"))));
  const all = await D.deleteEverything({ dataDir, db, secrets: new MemorySecretStore(), confirmed: true, tmpDir: path.join(root, "t") });
  ok("'Delete everything' removes the database and with it the whole ledger", all.ok && !existsSync(dataDir));
  rmSync(root, { recursive: true, force: true });
}
console.log(failures === 0 ? "\nall ledger tests passed" : `\n${failures} ledger test(s) FAILED`);
process.exit(failures === 0 ? 0 : 1);
