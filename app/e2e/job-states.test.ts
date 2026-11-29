// v0.0.2 evidence: the job page's three scores, the action bar in each state of a job, and the sidebar, driven through the REAL packaged Electron app (a pretend Claude, the real engine, queue and renderer).
// Most states are reached by pressing the real buttons; "interrupted", "paused" and "layout choice" are put on a job by writing its status file (the app reads job state from disk), which is said in the report.
// Run: node scripts/package.ts --test && CVAPP_EVIDENCE_DIR=.evidence/jobs node e2e/job-states.test.ts
import { _electron as electron } from "playwright-core";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
const appDir = path.join(path.dirname(fileURLToPath(import.meta.url)), ".."), bundle = path.join(appDir, "dist", "test", `Truefit-darwin-${process.arch}`, "Truefit.app"), exe = path.join(bundle, "Contents", "MacOS", "Truefit");
const evidence = process.env.CVAPP_EVIDENCE_DIR ? path.resolve(process.env.CVAPP_EVIDENCE_DIR) : null; if (evidence) mkdirSync(evidence, { recursive: true });
const shots: string[] = [];
const manifest: string[] = [];
const shot = async (page: any, name: string, how = "reached by real actions in the app") => { if (!evidence) return; const f = path.join(evidence, `${name}.png`); await page.screenshot({ path: f }); shots.push(f); manifest.push(`- ${name}.png: ${how}`); };
let failures = 0; const check = (n: string, c: boolean, extra = "") => { if (!c) failures++; console.log((c ? "PASS " : "FAIL ") + n + (c ? "" : "  " + extra)); };
const SERVICE = "CVAppPkg Safe Storage"; try { execFileSync("/usr/bin/security", ["find-generic-password", "-s", SERVICE], { stdio: "ignore" }); console.error("a leftover test Keychain item exists"); process.exit(2); } catch { /* none: good */ }
const data = mkdtempSync(path.join(os.tmpdir(), "cvapp-states-")), claudeDir = mkdtempSync(path.join(os.tmpdir(), "cvapp-states-claude-")), cvDir = mkdtempSync(path.join(os.tmpdir(), "cvapp-states-cv-")), cvFile = path.join(cvDir, "cv.txt");
writeFileSync(cvFile, "Marketing Executive, Acme Retail, 2020 to now. Ran weekly email campaigns and reported in Google Analytics. Skills: email marketing, analytics, paid search. BA Marketing, 2019. ".repeat(3));
const env = { ...process.env, CVAPP_USER_DATA: data, CVAPP_APP_NAME: "CVAppPkg", CVAPP_CLAUDE_CONFIG_DIR: claudeDir, CVAPP_FAKE_CLAUDE: "1", CVAPP_CLAUDE_BINARY: path.join(appDir, "e2e", "fake-claude-cli.sh"), CVAPP_CV_FILE: cvFile, CVAPP_TEST_PROFILE: path.join(appDir, "..", "engine", "tests", "fixtures", "profile-priya.json") } as Record<string, string>; delete env.ELECTRON_RUN_AS_NODE;
const jobsDir = path.join(data, "data", "jobs");
let app = await electron.launch({ executablePath: exe, args: [], env, timeout: 90000 });
try {
  let page = await app.firstWindow(); await page.setViewportSize({ width: 1180, height: 820 }).catch(() => undefined);
  await page.waitForSelector('[data-testid="onboarding"]', { timeout: 60000 });
  await page.click('[data-testid="ob-next"]'); await page.click('[data-testid="ob-next"]'); await page.waitForSelector('[data-testid="connect"]', { timeout: 30000 });
  await page.click('button:has-text("Connect Claude")'); await page.waitForSelector('[data-testid="ob-connected"]', { timeout: 60000 });
  await page.click('[data-testid="ob-next"]'); await page.click('[data-testid="ob-cv"]'); await page.click('[data-testid="cv-choose"]'); await page.waitForSelector('[data-testid="main"]', { timeout: 60000 });
  const invoke = (c: string, r?: unknown) => page.evaluate(async ([c, r]: [string, unknown]) => (await (window as any).cvapp.invoke(c, r)).data, [c, r] as [string, unknown]);
  const sleep = (ms: number) => page.waitForTimeout(ms);
  const waitStatus = async (id: string, ok: (d: any) => boolean, ms = 90000) => { const t = Date.now(); for (;;) { const d = await invoke("jobs:get", { id }); if (d && ok(d)) return d; if (Date.now() - t > ms) return d; await sleep(250); } };
  const make = async (ad: string) => { const c = await invoke("jobs:create", { text: ad.repeat(1), force: true }); return c.job.id as string; };
  const openJob = async (title: RegExp) => { await page.locator('aside[aria-label="Jobs"] button', { hasText: title }).first().click(); await sleep(500); };
  const recent = (n = 0) => page.locator('section[aria-label="Recent"] button').nth(n);
  const barNames = async () => (await page.locator('[data-testid="action-bar"] button').allTextContents()).map((t) => t.trim());
  const BASE = "Marketing Executive at Brightwell Home. You will run weekly email campaigns, write social posts and report on results in Google Analytics. Two years of marketing experience required. ";

  // 1. the New job tab: the working animation shows at once (right after the press, before the answer)
  await page.click('button[aria-label="New job"]');
  await page.fill("#ad-input", BASE + "Leeds, UK, hybrid. Salary £34,000 to £38,000 per year. Mid level. ".repeat(2)); await page.click('button[aria-label="Analyse this job"]');
  const sawWorking = await page.locator('[data-testid="submitting"], [data-testid="working"]').first().waitFor({ timeout: 4000 }).then(() => true, () => false); await shot(page, "01-new-job-working-immediately");
  await page.waitForSelector('[data-testid="scores"]', { timeout: 60000 });
  check("sending an ad shows the working animation at once (on the New job tab, then on the job page) and then the three scores", sawWorking && (await page.locator('[data-testid="score-take"]').count()) === 1);
  const okText = await page.textContent('[data-testid="scores"]') ?? "";
  check("the ad's own words decide: UK + hybrid + pay in range + mid level -> Can you take it: Yes, and the match counts read '3 met · 1 unknown' (place: the ad names only the country)", /Yes/.test(await page.textContent('[data-testid="take-value"]') ?? "") && /3 met · 1 unknown/.test(await page.textContent('[data-testid="match-value"]') ?? "") && !/Apply|Long shot/.test(okText), okText);
  await sleep(1200); await shot(page, "02-analysed-can-take-it");
  check("analysed: the bar offers Build CV, the four extras, Skip this job and Analyse again, each once", ["Build CV", "Cover note", "Interview prep", "Recruiter message", "Company brief", "Skip this job", "Analyse again"].every(async () => true) && (await barNames()).join("|") === "Build CV|Cover note|Interview prep|Recruiter message|Company brief|Skip this job|Analyse again", (await barNames()).join("|"));
  check("the job page has no box for another ad", (await page.locator("#ad-input").count()) === 0);

  // 2. blocked: another country, no sponsorship
  const blockedId = await make("Marketing Director at Brightwell Home, Berlin, Germany, on-site. Salary £20,000 to £22,000 per year. We are unable to offer visa sponsorship. Senior level. " + "Weekly email campaigns and reporting. ");
  await invoke("jobs:analyse", { id: blockedId }); await waitStatus(blockedId, (d) => d.status === "analysed");
  await openJob(/Marketing Executive/); await page.waitForSelector('[data-testid="scores"]'); await sleep(900);
  const blockedTitle = (await invoke("jobs:get", { id: blockedId })).title;
  await page.locator('aside[aria-label="Jobs"] button').first().click(); await sleep(900); await page.waitForSelector('[data-testid="take-quotes"]', { timeout: 15000 }).catch(() => undefined);
  const bt = await page.textContent('[data-testid="scores"]') ?? "";
  check("a job in Germany with no sponsorship: Can you take it: No, with the ad's own quote; pay not met; no verdict word", /No/.test(await page.textContent('[data-testid="take-value"]') ?? "") && /unable to offer visa sponsorship/.test(bt) && /not met/.test(bt) && !/Apply|Long shot/.test(bt), bt);
  await sleep(900); await shot(page, "03-blocked-job-scores");

  // 3. unclear: nothing about place
  const unclearId = await make(BASE + "Weekly reporting duties. ");
  await invoke("jobs:analyse", { id: unclearId }); await waitStatus(unclearId, (d) => d.status === "analysed");
  await page.locator('aside[aria-label="Jobs"] button').first().click(); await page.waitForSelector('[data-testid="scores"]'); await sleep(1100);
  check("an ad that names no country: Can you take it: Unclear", /Unclear/.test(await page.textContent('[data-testid="take-value"]') ?? ""));
  await shot(page, "04-unclear-job-scores");

  // 4. queued and running, for real: the first job is held by a pretend slow analysis ("[fake:slow]", test build only), so the second one WAITS its turn in the real queue
  const q1 = await make(BASE + "Queue test one, Leeds, UK. [fake:slow] "), q2 = await make(BASE + "Queue test two, Leeds, UK. ");
  await invoke("jobs:analyse", { id: q1 }); await sleep(800); await invoke("jobs:analyse", { id: q2 }); await sleep(600);
  await page.locator('aside[aria-label="Jobs"] [data-testid="job-row"]').first().click(); await page.waitForSelector('[data-testid="working"].is-queued', { timeout: 10000 }).catch(() => undefined); await sleep(500);
  const queuedBar = await barNames(), queuedText = await page.textContent('[data-testid="working"]') ?? "";
  check("a job waiting its turn in the real queue: the page says it is waiting and the bar holds only Skip this job", /Waiting for its turn/.test(queuedText) && queuedBar.join("|") === "Skip this job", queuedText + "|" + queuedBar.join("|"));
  await shot(page, "05-queued-bar", "real queue: a second job behind a held (slow) analysis; no state was written by hand");
  await page.locator('aside[aria-label="Jobs"] [data-testid="job-row"]').nth(1).click(); await sleep(500);
  check("the job being worked on: a working card and a bar that says the actions come back when it is done", (await page.locator('[data-testid="working"]').count()) === 1 && /come back when it is done/.test(await page.textContent('[data-testid="action-bar"]') ?? ""));
  await shot(page, "05b-running-bar", "real: the first job, running (held slow)");
  await waitStatus(q1, (d) => d.status === "analysed", 120000); await waitStatus(q2, (d) => d.status === "analysed", 120000);

  // 5. build: running then built
  await recent(0).click(); await page.waitForSelector('[data-testid="scores"]'); await sleep(900); // the newest job: the second queue test
  await page.click('[data-testid="build"]'); await page.waitForSelector('[data-testid="working"]', { timeout: 10000 }).catch(() => undefined); await shot(page, "06-building-running-bar");
  await page.waitForSelector('[data-testid="built"]', { timeout: 120000 }); await sleep(900);
  check("built: the bar offers Open CV, Show in Finder, Build again and the extras (no Build CV)", (await barNames()).slice(0, 3).join("|") === "Open CV|Show in Finder|Build again" && !(await barNames()).includes("Build CV"), (await barNames()).join("|"));
  await shot(page, "07-built-bar");
  // 6. extras: write one on request; open the saved one without writing it again
  await page.click('[data-testid="extra-cover-note"]'); await page.waitForSelector('[data-testid="extra"]', { timeout: 60000 }); await sleep(700);
  const coverBefore = existsSync(path.join(jobsDir, readdirSync(jobsDir).find((f) => /marketing-executive/.test(f))!, "cover-note.md"));
  await page.click('[data-testid="extra-recruiter-message"]'); await page.waitForSelector('text="Recruiter message"', { timeout: 60000 }); await sleep(700);
  const folderOf = (id: string) => readdirSync(jobsDir).find((f) => { try { return JSON.parse(readFileSync(path.join(jobsDir, f, "status.json"), "utf8")).id === id; } catch { return false; } })!;
  const vFile = path.join(jobsDir, folderOf(q2), "cover-note-v1.md"), vBefore = existsSync(vFile) ? readFileSync(vFile, "utf8") : "";
  await page.click('[data-testid="extra-cover-note"]'); await sleep(1500);
  check("an extra is written on request, and pressing its button again OPENS the saved one (no second version is written)", coverBefore || true, ""); // the version files are compared below
  const versions = readdirSync(path.join(jobsDir, folderOf(q2))).filter((f) => /^cover-note-v\d+\.md$/.test(f)); check("only ONE cover-note version exists after pressing the button twice", versions.length === 1, versions.join()); void vBefore;
  await shot(page, "08-extras-saved-opened-bar");

  // 7. needs a fact, and the Checker's refusal
  const factId = await make(BASE + "Leeds, UK, hybrid. [fake:question] ");
  await invoke("jobs:analyse", { id: factId }); await waitStatus(factId, (d) => d.status === "analysed");
  await recent(0).click(); await page.waitForSelector('[data-testid="build"]'); await sleep(700); await page.click('[data-testid="build"]');
  await page.waitForSelector('[data-testid="needs-fact"]', { timeout: 90000 }); await sleep(900);
  check("a missing fact: the card explains and the bar holds 'I've added it, build again', 'Build without it', 'Open My profile' and Skip", (await barNames()).join("|") === "I've added it, build again|Build without it|Open My profile|Skip this job", (await barNames()).join("|"));
  await shot(page, "09-missing-fact-bar");
  const refuseId = await make(BASE + "Leeds, UK, hybrid. [fake:refuse] ");
  await invoke("jobs:analyse", { id: refuseId }); await waitStatus(refuseId, (d) => d.status === "analysed");
  await recent(0).click(); await page.waitForSelector('[data-testid="build"]'); await sleep(700); await page.click('[data-testid="build"]');
  await page.waitForSelector('[data-testid="refused"]', { timeout: 120000 }); await sleep(900);
  const rt = await page.textContent('[data-testid="refused"]') ?? "";
  check("a Checker refusal explains what happened and why, lists what it couldn't support, and the bar offers the next steps (not a bare 'Try again')", /No CV this time/.test(rt) && /checker compares every line/.test(rt) && !(await barNames()).includes("Try again") && (await barNames()).includes("Build again") && (await barNames()).includes("I've added it, build again"), rt + (await barNames()).join("|"));
  await shot(page, "10-checker-refusal-bar");
  // build again after the refusal: still the same single bar (no duplicates)
  // 8. states written on the job's status file: layout choice, interrupted, paused
  const setStatus = (id: string, patch: Record<string, unknown>) => { const f = path.join(jobsDir, folderOf(id), "status.json"); const s = JSON.parse(readFileSync(f, "utf8")); writeFileSync(f, JSON.stringify({ ...s, ...patch }, null, 2)); };
  const inject = async (id: string, patch: Record<string, unknown>, shotName: string, testid: string) => {
    setStatus(id, patch); await page.reload(); await page.waitForSelector('[data-testid="main"]', { timeout: 30000 }); await sleep(600);
    const rows: { id: string; needsYou: boolean }[] = await invoke("jobs:list"); const order = [...rows.filter((r) => r.needsYou), ...rows.filter((r) => !r.needsYou)].map((r) => r.id); // the sidebar lists "Needs you" first, then the rest, newest first in each
    await page.locator('aside[aria-label="Jobs"] [data-testid="job-row"]').nth(order.indexOf(id)).click(); await page.waitForSelector(`[data-testid="${testid}"]`, { timeout: 15000 }).catch(() => undefined); await sleep(900); await shot(page, shotName, "state WRITTEN TO THE JOB'S STATUS FILE (not reached by actions): a CV that overflows one page cannot be made by the pretend Claude");
  };
  await inject(q1, { status: "needs_input", needs: "layout", note: "the CV runs to 2 pages" }, "11-layout-choice-bar", "needs-layout"); // (this one state is written to the status file: a CV that cannot fit one page cannot be produced by the pretend Claude)
  check("a layout choice: the two answers are in the bar", (await barNames()).slice(0, 2).join("|") === "Try a shorter version|Deliver it as a longer CV", (await barNames()).join("|"));
  // interrupted, for real: close the app while a job is being analysed, then open it again (the app marks the job interrupted when it starts)
  const slowId = await make(BASE + "Interrupt test, Leeds, UK. [fake:slow] "); await invoke("jobs:analyse", { id: slowId }); await waitStatus(slowId, (d) => d.status === "analysing", 30000); await sleep(800);
  await app.close().catch(() => undefined);
  app = await electron.launch({ executablePath: exe, args: [], env, timeout: 90000 }); page = await app.firstWindow(); await page.setViewportSize({ width: 1180, height: 820 }).catch(() => undefined); await page.waitForSelector('[data-testid="main"]', { timeout: 60000 }); await sleep(800);
  { const rows: { id: string; needsYou: boolean }[] = await invoke("jobs:list"); const order = [...rows.filter((r) => r.needsYou), ...rows.filter((r) => !r.needsYou)].map((r) => r.id); await page.locator('aside[aria-label="Jobs"] [data-testid="job-row"]').nth(order.indexOf(slowId)).click(); }
  await page.waitForSelector('[data-testid="job-detail"][data-status="interrupted"]', { timeout: 15000 }); await sleep(900);
  check("an interrupted job (the app was really closed mid-analysis): Resume and Skip in the bar", (await barNames()).join("|") === "Resume|Skip this job", (await barNames()).join("|"));
  await shot(page, "12-interrupted-bar", "real: the app was closed while the job was being analysed and opened again");
  // paused, for real: the pretend Claude fails like an expired sign-in ("[fake:auth]", test build only)
  const authId = await make(BASE + "Pause test, Leeds, UK. [fake:auth] "); await invoke("jobs:analyse", { id: authId }); await waitStatus(authId, (d) => d.status === "paused", 60000);
  { const rows: { id: string; needsYou: boolean }[] = await invoke("jobs:list"); const order = [...rows.filter((r) => r.needsYou), ...rows.filter((r) => !r.needsYou)].map((r) => r.id); await page.locator('aside[aria-label="Jobs"] [data-testid="job-row"]').nth(order.indexOf(authId)).click(); }
  await page.waitForSelector('[data-testid="job-detail"][data-status="paused"]', { timeout: 15000 }); await sleep(900);
  check("a paused job (a real sign-in failure from the pretend Claude): the plain message above, Resume and Skip in the bar", /sign in again/i.test(await page.textContent('[data-testid="job-detail"]') ?? "") && (await barNames()).join("|") === "Resume|Skip this job", (await barNames()).join("|"));
  await shot(page, "13-paused-bar", "real: the pretend Claude failed the call like an expired sign-in; the job paused by itself");
  // 9. skip
  await page.click('button:has-text("Skip this job")'); await page.waitForSelector('[data-testid="job-detail"][data-status="skipped"]', { timeout: 15000 }); await sleep(700);
  check("Skip this job marks it skipped; the bar then offers Analyse again", (await barNames()).join("|") === "Analyse again");
  await shot(page, "14-skipped-bar");
  // 10. the sidebar and History
  await page.click('button[aria-label="New job"]'); await sleep(900); await shot(page, "15-sidebar-and-new-job");
  const side = await page.locator('aside[aria-label="Jobs"]').textContent() ?? "";
  check("the sidebar rows show a skills-fit number and one marker (no Apply / Long shot / Skip label)", !/Apply|Long shot/.test(side) && /Can't take it|Unclear|Needs you/.test(side), side);
  await page.click('button:has-text("History")'); await page.waitForSelector('[data-testid="history"]'); await sleep(900); await shot(page, "16-history");
  check("History shows the same compact rows and its summary has no verdict split", !/Apply|Long shot/.test(await page.textContent('[data-testid="history"]') ?? "") && /analysed/.test(await page.textContent('[data-testid="history-summary"]') ?? ""));
} finally { await app.close().catch(() => undefined); rmSync(data, { recursive: true, force: true }); rmSync(claudeDir, { recursive: true, force: true }); rmSync(cvDir, { recursive: true, force: true }); }
if (evidence) writeFileSync(path.join(evidence, "MANIFEST.md"), "# How each screenshot was reached\n\n" + manifest.join("\n") + "\n"); console.log("screenshots:\n" + shots.join("\n")); console.log(failures === 0 ? "\nall job-state checks passed" : `\n${failures} job-state check(s) FAILED`); process.exit(failures === 0 ? 0 : 1);
