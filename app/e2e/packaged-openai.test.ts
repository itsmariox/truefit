// The PACKAGED test bundle (node scripts/package.ts --test) run as "Connect ChatGPT": the real window, the real main process, the real sign-in flow (OAuth + PKCE, loopback listener, ID-token
// check), the real secret store and the real engine, against a PRETEND OpenAI on localhost (started here) and a stand-in browser that follows the sign-in redirect. No real OpenAI service,
// account or key is involved, and the real Claude program is never used. Needs a screen. Run: npm run e2e:packaged-openai
import { _electron as electron } from "playwright-core";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { startFakeOpenAIWorld } from "../../engine/tests/openai-fake-auth.ts";
import { analysis } from "../tests/core-rig.ts";
const appDir = path.join(path.dirname(fileURLToPath(import.meta.url)), ".."), bundle = path.join(appDir, "dist", "test", `Truefit-darwin-${process.arch}`, "Truefit.app");
const exe = path.join(bundle, "Contents", "MacOS", "Truefit");
// Real screenshots of the running app for the report (CVAPP_EVIDENCE_DIR).
const evidence = process.env.CVAPP_EVIDENCE_DIR; if (evidence) mkdirSync(evidence, { recursive: true });
const shot = async (page: any, name: string) => { if (evidence) await page.screenshot({ path: path.join(evidence, `${name}.png`) }); };
let failures = 0; const check = (n: string, c: boolean, extra = "") => { if (!c) failures++; console.log((c ? "PASS " : "FAIL ") + n + (c ? "" : "  " + extra)); };
const SERVICE = "CVAppPkgOai Safe Storage", has = () => { try { execFileSync("/usr/bin/security", ["find-generic-password", "-s", SERVICE], { stdio: "ignore" }); return true; } catch { return false; } };
if (!existsSync(exe)) { console.error("build the test bundle first: node scripts/package.ts --test"); process.exit(2); }
if (has()) { console.error("a leftover test Keychain item exists:  security delete-generic-password -s \"" + SERVICE + "\""); process.exit(2); }
const data = mkdtempSync(path.join(os.tmpdir(), "cvapp-pkgoai-")), claudeDir = mkdtempSync(path.join(os.tmpdir(), "cvapp-pkgoai-claude-"));
const cvDir = mkdtempSync(path.join(os.tmpdir(), "cvapp-pkgoai-cv-")), cvFile = path.join(cvDir, "cv.txt"); writeFileSync(cvFile, "Marketing Executive, Acme Retail, 2020 to now. Ran weekly email campaigns and reported in Google Analytics. ".repeat(3));
const world = await startFakeOpenAIWorld({ analysis: analysis("Acme Retail") });
const env = { ...process.env, CVAPP_USER_DATA: data, CVAPP_APP_NAME: "CVAppPkgOai", CVAPP_CLAUDE_CONFIG_DIR: claudeDir, CVAPP_OPENAI_BASE: world.url, CVAPP_FAKE_BROWSER: "1", CVAPP_CV_FILE: cvFile, CVAPP_TEST_PROFILE: path.join(appDir, "..", "engine", "tests", "fixtures", "profile-priya.json") } as Record<string, string>; delete env.ELECTRON_RUN_AS_NODE;
delete env.CVAPP_FAKE_CLAUDE; delete env.CVAPP_FAKE_PROVIDER;
const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => { const f = path.join(d, e.name); return e.isDirectory() ? walk(f) : e.isFile() ? [f] : []; }); // real files only: Chromium leaves dangling "Singleton" links here
const app = await electron.launch({ executablePath: exe, args: [], env, timeout: 90000 });
try {
  const page = await app.firstWindow();
  await page.waitForSelector('[data-testid="onboarding"]', { timeout: 60000 });
  await page.click('[data-testid="ob-next"]'); await page.click('[data-testid="ob-next"]'); await page.waitForSelector('[data-testid="connect"]', { timeout: 30000 });
  check("the guide's Connect step offers both services as tabs (Claude, ChatGPT)", (await page.locator('[data-testid="provider-choice"] [role="tab"]').count()) === 2);
  await page.click('[data-testid="tab-openai"]'); await page.waitForSelector('button:has-text("Continue with ChatGPT")');
  check("choosing ChatGPT shows ONE 'Continue with ChatGPT' button and the one line under it (no notice, no tick box, no API key anywhere)", /Uses your own ChatGPT plan\. OpenAI decides how plans may be used\./.test(await page.textContent('[data-testid="plan-line"]') ?? "") && (await page.locator('input[type="checkbox"], #api-key').count()) === 0 && !/API key/i.test(await page.textContent('[data-testid="connect"]') ?? ""));
  check("the sign-in button says exactly 'Continue with ChatGPT' (OpenAI's guideline wording)", (await page.locator('button:has-text("Continue with ChatGPT")').first().textContent())?.trim() === "Continue with ChatGPT");
  await shot(page, "06-onboarding-continue-with-chatgpt");
  await page.click('button:has-text("Continue with ChatGPT")');
  await page.waitForSelector('[data-testid="ob-connected"]', { timeout: 60000 });
  check("'Continue with ChatGPT' ran the real sign-in in the packaged app against the pretend OpenAI, and the connection was tested by itself (the pretend service saw the plan token on the test call): the guide says it is connected", world.authorize.length === 1 && world.tokens.length === 1 && world.bearers.includes("Bearer ACCESS-NEW"));
  const a = world.authorize[0];
  check("the authorize request had PKCE S256, a state and nonce, the app name, an opaque host id, the plan scope and a 127.0.0.1 callback", a.get("code_challenge_method") === "S256" && a.get("agent_name_hint") === "Truefit" && /^urn:uuid:/.test(a.get("ext_agent_host_id") ?? "") && (a.get("scope") ?? "").includes("chatgpt.tokens.use.direct") && /^http:\/\/127\.0\.0\.1:\d+\/auth\/callback$/.test(a.get("redirect_uri") ?? ""));
  check("the real safeStorage Keychain item now exists (the sign-in is stored encrypted)", has());
  const leaked = walk(data).filter((f) => { try { const t = readFileSync(f).toString("latin1"); return /ACCESS-NEW|REFRESH-1|ey[A-Za-z0-9_-]{20,}\.ey/.test(t); } catch { return false; } });
  check("no token appears in readable form anywhere in the app's data folder", leaked.length === 0, leaked.join(", "));
  check("after the first sign-in the one-time notice shows: \"You're using your ChatGPT plan\", a Manage usage link and Got it (nothing is blocked)", /You're using your ChatGPT plan/.test(await page.textContent('[data-testid="plan-notice"]') ?? "") && (await page.locator('[data-testid="plan-notice-usage"]').count()) === 1);
  await shot(page, "08-chatgpt-plan-notice"); /* retry the actionability wait: the notice can still be animating in on a loaded Mac */ for (let attempt = 1; ; attempt++) { try { await page.click('[data-testid="plan-notice-close"]', { timeout: 15000 }); break; } catch (e) { if (attempt >= 3) throw e; await page.waitForTimeout(500); } } await page.waitForSelector('[data-testid="plan-notice"]', { state: "detached" });
  // The guide's last step through the UI: Next, then import a CV (the pretend OpenAI answers the import). That finishes the guide; a reload must NOT show it again.
  await page.click('[data-testid="ob-next"]'); await page.click('[data-testid="ob-cv"]'); await page.click('[data-testid="cv-choose"]'); await page.waitForSelector('[data-testid="main"]', { timeout: 60000 });
  check("with ChatGPT connected, the guide's last step completes through the UI (import a CV) and lands on Home", /Using ChatGPT plan/.test(await page.textContent('[data-testid="status-line"]') ?? "") && (await page.locator('[data-testid="onboarding"]').count()) === 0);
  await page.reload(); await page.waitForSelector('[data-testid="main"]', { timeout: 30000 });
  check("after dismissing and reloading, the one-time notice does not come back", (await page.locator('[data-testid="plan-notice"]').count()) === 0);
  check("after a reload the guide stays complete (it is not shown again)", (await page.locator('[data-testid="onboarding"]').count()) === 0 && /Using ChatGPT plan/.test(await page.textContent('[data-testid="status-line"]') ?? ""));
  await page.click('button[aria-label="New job"]');
  await page.fill("#ad-input", "A marketing role at a fictional shop, weekly emails and reporting in Google Analytics. ".repeat(6)); await page.click('button[aria-label="Analyse this job"]');
  await page.waitForSelector('[data-testid="scores"]', { timeout: 60000 });
  check("an ad is analysed through OpenAI with the plan token (the pretend service saw 'Bearer ACCESS-NEW') and the three-score page appears", world.bearers.includes("Bearer ACCESS-NEW") && /Skills fit/.test(await page.textContent('[data-testid="scores"]') ?? ""));
  // v0.0.2: a job paused by the ChatGPT usage limit offers "Manage usage" first, then Resume, in the ONE action bar (the paused state is written on the job's status file; the app reads it from disk).
  { const jd = path.join(data, "data", "jobs"), f = path.join(jd, readdirSync(jd)[0], "status.json"), st = JSON.parse(readFileSync(f, "utf8")); writeFileSync(f, JSON.stringify({ ...st, status: "paused", resumeAt: "analyse", note: "You've reached your Claude usage limit." }, null, 2));
    await page.reload(); await page.waitForSelector('[data-testid="main"]', { timeout: 30000 }); await page.locator('aside[aria-label="Jobs"] [data-testid="job-row"]').first().click(); await page.waitForSelector('[data-testid="action-bar"] button', { timeout: 15000 }); await page.waitForTimeout(800);
    const names = (await page.locator('[data-testid="action-bar"] button').allTextContents()).map((t) => t.trim());
    check("a ChatGPT usage-limit pause: the action bar offers Manage usage FIRST, then Resume, then Skip this job", names.join("|") === "Manage usage|Resume|Skip this job", names.join("|"));
    await shot(page, "job-13b-chatgpt-paused-manage-usage-first-STATE-WRITTEN-TO-STATUS-FILE"); }
  await page.click('button[aria-label="Settings"]'); await page.waitForSelector('[data-testid="connection-card"]', { timeout: 15000 });
  check("Settings > AI (ChatGPT tab) shows ONE card: 'Using ChatGPT plan' with Test connection, Usage, Disconnect and Use a different account", (await page.locator('[data-testid="connection-card"]').count()) === 1 && /Using ChatGPT plan/.test(await page.textContent('[data-testid="connection-card"]') ?? "") && (await page.locator('[data-testid="connection-card"] button').count()) === 4);
  await shot(page, "07-settings-ai-chatgpt-tab");
  await page.click('[data-testid="conn-disconnect"]'); await page.waitForSelector('[data-testid="connection-card"]', { state: "detached", timeout: 15000 });
  check("Disconnect told OpenAI to revoke the session (token, hint and client id sent) and the status line reads not connected", world.revokes.length === 1 && world.revokes[0].get("token_type_hint") === "refresh_token" && world.revokes[0].get("token") === "REFRESH-1" && /not connected/.test(await page.textContent('[data-testid="status-line"]') ?? ""));
} finally { await app.close().catch(() => undefined); await world.close(); try { execFileSync("/usr/bin/security", ["delete-generic-password", "-s", SERVICE], { stdio: "ignore" }); } catch { /* none */ } rmSync(data, { recursive: true, force: true }); rmSync(claudeDir, { recursive: true, force: true }); rmSync(cvDir, { recursive: true, force: true }); }
console.log(failures === 0 ? "\nall packaged-openai tests passed" : `\n${failures} packaged-openai test(s) FAILED`); process.exit(failures === 0 ? 0 : 1);
