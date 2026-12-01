// Talk, the Interviewer: through the REAL access runtime and runner, on BOTH providers (the Claude program faked, ChatGPT as a pretend local web service). It proposes changes; code turns them into
// patch operations through an allow-list; the hard facts and preferences are never shown to it and never written; and nothing personal reaches either service (the current details, an EARLIER email that
// exists only in the privacy list, a stranger's email in what was typed, and the same canaries in the scrollback).
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
const dir = path.dirname(fileURLToPath(import.meta.url));
const { openDb } = await import("../src/store/db.ts");
const { migrate } = await import("../src/store/migrate.ts");
const { MIGRATIONS } = await import("../src/store/schema.ts");
const { setSettings } = await import("../src/store/settings-store.ts");
const { recordFacts } = await import("../src/store/identity-history.ts");
const { MemorySecretStore } = await import("../src/store/secrets.ts");
const { createAccessRuntime } = await import("../src/access/runtime.ts");
const { createOpenAIProvider } = await import("../src/agents/openai-provider.ts");
const { startFakeOpenAI, sse, completed } = await import("./openai-fake-server.ts");
const { SCHEMAS } = await import("../src/agents/schemas.ts");
const { strictSchemaProblems } = await import("../src/agents/openai-schema.ts");
const TI = await import("../src/talk-interviewer.ts");
const TC = await import("../src/store/talk-commit.ts");
const { migrateV1ToV2 } = await import("../src/profile-v2.ts");
const { maskContacts } = await import("../src/persona.ts");
const P = await import("../src/store/profile-store.ts");
let failures = 0; const ok = (n: string, c: boolean) => { if (!c) failures++; console.log((c ? "PASS " : "FAIL ") + n); };
const priya = JSON.parse(readFileSync(path.join(dir, "fixtures", "profile-priya.json"), "utf8"));
const T = new Date("2026-03-01T10:00:00Z");
const OLD_EMAIL = "old.priya@example.org", STRANGER = "recruiter.person@example.net", IN_ROLE = "contact-in-role@example.invalid", LONGURL = "https://long.example.invalid/" + "q".repeat(300) + "/tailcanary";

ok("schema: the Interviewer's schema is acceptable to strict mode", strictSchemaProblems(SCHEMAS.interviewer).length === 0);

// ---- what it is shown ----
const p2 = migrateV1ToV2(priya, T.toISOString()), shown = TI.factsText(p2) + TI.reviewText(p2, T);
ok("shown: the facts and review text carry no name, email, phone, city or preference", !shown.includes(priya.identity.name) && !shown.includes(priya.identity.email) && !shown.includes(priya.identity.phone) && !/Salary floor|Right to work|workAuthorised/i.test(shown));
ok("shown: every job and achievement is listed with its id, and items under review say so", p2.facts.roles.every((r) => shown.includes(`[${r.id}]`)) && p2.facts.roles[0].bullets.every((b) => shown.includes(`[${b.id}]`)));

// ---- what it may propose ----
{ const role = p2.facts.roles[0], b = role.bullets[0];
  const ans = { reply: "ok", ops: [
    { op: "addRole", ref: "j1", title: "Chef", company: "Salt", start_year: 2021, start_month: 3, current: true, tags: [] },
    { op: "addBullet", role_id: "j1", text: "Ran the pass on busy nights", tags: ["Kitchen", "x", "y", "z"] },
    { op: "editBullet", id: b.id, text: "Grew the list by 41%", tags: [] }, { op: "removeSkill", name: p2.facts.skills[0].name, tags: [] },
    { op: "setLocked", field: "email", value: "x@y.org", tags: [] }, { op: "setPreferences", rules: { salaryFloor: 1 }, tags: [] }, { op: "editRole", id: role.id, title: "Boss", own_venture: true, tags: [] }, "junk", null] };
  const r = TI.opsFromModel(ans);
  ok("allow-list: setLocked, a preferences operation and junk are dropped; the rest become patch operations", r.ops.length === 5 && r.dropped === 4 && !r.ops.some((o) => (o.op as string) === "setLocked"));
  const add = r.ops[0] as { id: string }, bul = r.ops[1] as { roleId: string; tags: string[] };
  ok("allow-list: a new job's ref ties its achievements to it, tags are lower-cased and at most three", bul.roleId === add.id && bul.tags.join() === "kitchen,x,y");
  const db = openDb(":memory:"); migrate(db, MIGRATIONS); P.saveProfileV2(db, p2, T);
  const pr = TC.proposeOps(db, p2, r.ops, { quote: "I did these", now: T });
  ok("proposal from the Interviewer's operations: the card shows each change, and nothing is saved yet", pr.ok && P.loadProfileV2(db).status === "ok" && JSON.stringify((P.loadProfileV2(db) as { profile: typeof p2 }).profile.facts) === JSON.stringify(p2.facts));
  if (pr.ok) { TC.commitProposal(db, pr.id, T); const s = (P.loadProfileV2(db) as { profile: typeof p2 }).profile;
    ok("Save: the new job has its achievement, the edit and the removal are in, hard facts and preferences are exactly as before", s.facts.roles.at(-1)!.bullets[0].text === "Ran the pass on busy nights" && s.facts.roles[0].title === "Boss" && s.facts.roles[0].ownVenture === true && !s.facts.skills.some((x) => x.name === p2.facts.skills[0].name) && JSON.stringify(s.locked) === JSON.stringify(p2.locked) && JSON.stringify(s.preferences) === JSON.stringify(p2.preferences)); } }

// ---- through both providers, with masking ----
const cfg = { models: { analyst: "m", writer: "m", checker: "m", coach: "m" }, agentTimeoutSeconds: 5, researchTimeoutSeconds: 5, maxAdChars: 30000 };
const ANSWER = { reply: "Got it. I suggest adding that.", ops: [{ op: "addSkill", name: "Kubernetes", tags: [] }] };
async function ask(provider: "claude" | "openai") {
  const root = mkdtempSync(path.join(os.tmpdir(), "cvapp-talk-")), db = openDb(":memory:"); migrate(db, MIGRATIONS);
  const seenText: string[] = []; let srv: Awaited<ReturnType<typeof startFakeOpenAI>> | null = null;
  recordFacts(db, { email: OLD_EMAIL }, T); // an EARLIER value: only the privacy list holds it
  const query = (a: { prompt: string; options: any }) => { seenText.push(String(a.prompt) + "\n" + String(a.options.systemPrompt)); return (async function* () {
    yield { type: "system", subtype: "init", tools: ["StructuredOutput"], mcp_servers: [], plugins: [], skills: [], cwd: a.options.cwd, permissionMode: "default", apiKeySource: "none" };
    yield { type: "result", subtype: "success", is_error: false, structured_output: ANSWER, total_cost_usd: 0.01, modelUsage: { m: { inputTokens: 10, outputTokens: 5 } }, errors: [] }; })(); };
  srv = provider === "openai" ? await startFakeOpenAI({ "POST /v1/responses": (_r, res) => sse(res, completed(ANSWER)) }) : null;
  const rt = createAccessRuntime({ db, secrets: new MemorySecretStore(), statusRunner: async () => ({ code: 0, stdout: JSON.stringify({ loggedIn: true, authMethod: "claude.ai", subscriptionType: "pro", loginExpiresAt: "2099-01-01T00:00:00Z" }), timedOut: false, failedToStart: false }), query: query as never, now: () => T,
    base: { tone: "friendly", config: cfg, skillsDir: path.join(dir, "..", "skills"), tmpRoot: root, env: { PATH: "/usr/bin" }, now: () => T, ...(srv ? { provider: createOpenAIProvider({ getAuth: async () => ({ kind: "plan", token: "t" }), baseUrl: srv.url + "/v1" }) } : {}) } });
  if (provider === "openai") rt.access.chooseProvider("openai"); setSettings(db, { "claude.mode": "subscription" }, T);
  const mask = await rt.maskFor(priya); if (!mask) throw new Error("no masker");
  void maskContacts; void mask;
  const typed = `My email is ${priya.identity.email}, older ${OLD_EMAIL}, call ${priya.identity.phone}. A recruiter, ${STRANGER}, asked about Kubernetes. I used it at Acme.`;
  const withRole = JSON.parse(JSON.stringify(p2)); withRole.facts.roles[0].company = `Employer (${IN_ROLE})`; withRole.facts.roles[0].bullets[0].text = `Wrote about ${LONGURL} for the team`; withRole.facts.roles[0].bullets[0].meta.trust = "review"; // a stored fact (and a review item) that holds contact details of someone else
  const input = TI.interviewerInput(withRole, [{ role: "user" as const, text: `earlier I wrote to ${OLD_EMAIL}` }, { role: "assistant" as const, text: `noted ${STRANGER}` }], typed, T); // NOT masked here: the provider seam must mask every block itself (facts, review items, scrollback, message)
  const d = mkdtempSync(path.join(root, "talk-")); writeFileSync(path.join(d, "talk-input.json"), JSON.stringify(input));
  const res = await rt.runnerFor(priya)(d, "interviewer");
  const out = res.code === 0 ? JSON.parse(readFileSync(path.join(d, "interview.json"), "utf8")) : null;
  const sent = provider === "openai" ? srv!.seen.map((s) => s.raw).join("\n") : seenText.join("\n");
  if (srv) await srv.close(); rmSync(root, { recursive: true, force: true });
  return { res, out, sent };
}
for (const prov of ["claude", "openai"] as const) {
  const r = await ask(prov), PRIV = [priya.identity.email, OLD_EMAIL, STRANGER, "07700 900123", "07700900123", priya.identity.name];
  ok(`${prov}: the Interviewer answers through the runner (a reply and an operation)`, r.res.code === 0 && r.out.reply.startsWith("Got it") && r.out.ops[0].name === "Kubernetes");
  ok(`${prov}: the call really carried the Interviewer's instructions and the person's words (masked)`, /Profile interviewer/.test(r.sent) && /Kubernetes/.test(r.sent) && /\[email\]/.test(r.sent));
  ok(`${prov}: no email, phone or name reached the service: not the current ones, not an earlier email that only the privacy list holds, not a stranger's, not in the scrollback`, PRIV.every((v) => !r.sent.includes(v)));
}
console.log(failures === 0 ? "\nall talk-interviewer tests passed" : `\n${failures} talk-interviewer test(s) FAILED`); process.exit(failures === 0 ? 0 : 1);
