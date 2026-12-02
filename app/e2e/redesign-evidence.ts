// v0.0.2 redesign evidence: real PNG captures of the PACKAGED test app (a pretend Claude, the real engine and renderer, a synthetic profile and invented jobs) of every main screen in DARK and LIGHT,
// and, with CVAPP_README_DIR, the README images in dark. Run: node scripts/package.ts --test && CVAPP_EVIDENCE_DIR=../.evidence/redesign CVAPP_README_DIR=../.github/assets node e2e/redesign-evidence.ts
import { _electron as electron } from "playwright-core";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
const appDir = path.join(path.dirname(fileURLToPath(import.meta.url)), ".."), bundle = path.join(appDir, "dist", "test", `Truefit-darwin-${process.arch}`, "Truefit.app"), exe = path.join(bundle, "Contents", "MacOS", "Truefit");
const evidence = path.resolve(process.env.CVAPP_EVIDENCE_DIR ?? path.join(appDir, "..", ".evidence", "redesign")), readme = process.env.CVAPP_README_DIR ? path.resolve(process.env.CVAPP_README_DIR) : null; mkdirSync(evidence, { recursive: true });
try { execFileSync("/usr/bin/security", ["find-generic-password", "-s", "CVAppPkg Safe Storage"], { stdio: "ignore" }); console.error("a leftover test Keychain item exists"); process.exit(2); } catch { /* none: good */ }
const P = "https://github.com/itsmariox/truefit/releases/";
const server = http.createServer((_req, res) => { const rel = { tag_name: "v9.9.9", draft: false, prerelease: false, html_url: `${P}tag/v9.9.9`, assets: [{ name: "Truefit-mac-arm64.dmg", browser_download_url: `${P}download/v9.9.9/Truefit-mac-arm64.dmg` }] }; res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify(/\/latest/.test(_req.url ?? "") ? rel : [{ tag_name: "v9.9.9", draft: false, prerelease: false, html_url: `${P}tag/v9.9.9`, assets: [{ name: "Truefit-mac-arm64.dmg", browser_download_url: `${P}download/v9.9.9/Truefit-mac-arm64.dmg` }] }])); });
await new Promise<void>((r) => server.listen(0, "127.0.0.1", r)); const api = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
const data = mkdtempSync(path.join(os.tmpdir(), "cvapp-evid-")), claudeDir = mkdtempSync(path.join(os.tmpdir(), "cvapp-evid-claude-")), cvDir = mkdtempSync(path.join(os.tmpdir(), "cvapp-evid-cv-")), cvFile = path.join(cvDir, "cv.txt");
writeFileSync(cvFile, "Marketing Executive, Acme Retail, 2020 to now. Ran weekly email campaigns and reported in Google Analytics. Skills: email marketing, analytics, paid search. BA Marketing, 2019. ".repeat(3));
const env = { ...process.env, CVAPP_USER_DATA: data, CVAPP_APP_NAME: "CVAppPkg", CVAPP_CLAUDE_CONFIG_DIR: claudeDir, CVAPP_FAKE_CLAUDE: "1", CVAPP_CLAUDE_BINARY: path.join(appDir, "e2e", "fake-claude-cli.sh"), CVAPP_CV_FILE: cvFile, CVAPP_TEST_PROFILE: path.join(appDir, "..", "engine", "tests", "fixtures", "profile-priya.json"), CVAPP_UPDATE_API: api } as Record<string, string>; delete env.ELECTRON_RUN_AS_NODE;
const made: string[] = [];
let app = await electron.launch({ executablePath: exe, args: [], env, timeout: 90000 });
try {
  let page = await app.firstWindow(); const sleep = (ms: number) => page.waitForTimeout(ms);
  await page.setViewportSize({ width: 1180, height: 760 }).catch(() => undefined);
  const png = async (name: string) => { await page.mouse.move(2, 2); await sleep(500); await page.screenshot({ path: path.join(evidence, `${name}.png`) }); made.push(`${name}.png`); };
  const look = async (mode: "dark" | "light") => { await page.evaluate(async (t) => { await (window as any).cvapp.invoke("settings:set", { patch: { appearance: t } }); localStorage.setItem("truefit.appearance", t); }, mode); await page.reload(); await page.waitForSelector('[data-testid="onboarding"], [data-testid="main"]', { timeout: 60000 }); await sleep(900); };
  await page.waitForSelector('[data-testid="onboarding"]', { timeout: 60000 });
  const toConnect = async () => { while ((await page.locator('[data-step="2"]').count()) === 0) { if ((await page.locator('[data-step="0"]').count()) === 0 && (await page.locator('[data-step="1"]').count()) === 0) await page.click('button:has-text("Back")'); else await page.click('[data-testid="ob-next"]'); } };
  for (const mode of ["dark", "light"] as const) { await look(mode); await toConnect(); await sleep(600); await png(`onboarding-connect-${mode}`); }
  await look("dark"); await toConnect();
  await page.click('button:has-text("Connect Claude")'); await page.waitForSelector('[data-testid="ob-connected"]', { timeout: 60000 });
  await page.click('[data-testid="ob-next"]'); await page.click('[data-testid="ob-cv"]'); await page.click('[data-testid="cv-choose"]'); await page.waitForSelector('[data-testid="main"]', { timeout: 60000 });
  const invoke = (c: string, r?: unknown) => page.evaluate(async ([c, r]: [string, unknown]) => (await (window as any).cvapp.invoke(c, r)).data, [c, r] as [string, unknown]);
  const waitStatus = async (id: string, ok: (d: any) => boolean, ms = 90000) => { const t = Date.now(); for (;;) { const d = await invoke("jobs:get", { id }); if (d && ok(d)) return d; if (Date.now() - t > ms) return d; await sleep(250); } };
  const ads = [
    "Harbourline Foods, Head of Marketing. Berlin, Germany, on-site. Salary £20,000 to £22,000 per year. We are unable to offer visa sponsorship. Senior level. Weekly email campaigns and reporting. ",
    "Fernbrook Studio, Social Media Lead. You will run social posts and report on results in Google Analytics. Two years of marketing experience required. Weekly reporting duties. ",
    "Kestrel Outdoor, CRM Executive. You will run weekly email campaigns and report on results in Google Analytics. Two years of marketing experience required. Leeds, UK, hybrid. Salary £34,000 to £38,000 per year. Mid level. ",
    "Northwind Digital, Content Marketing Manager. You will run weekly email campaigns, write social posts and report on results in Google Analytics. Two years of marketing experience required. Leeds, UK, hybrid. Salary £34,000 to £38,000 per year. Mid level. ",
  ];
  for (const ad of ads) { const c = await invoke("jobs:create", { text: ad, force: true }); await invoke("jobs:analyse", { id: c.job.id }); await waitStatus(c.job.id, (d) => d.status === "analysed"); await sleep(1100); }
  // The pretend Claude names every job "Test Company, Marketing Executive" and rates every skill "strong", so the jobs are given invented names and varied ratings on disk (what the app reads at start), then the app is started again.
  await app.close(); const jobsDir = path.join(data, "data", "jobs"); const R = (priority: string, rating: string) => ({ text: "requirement", priority, rating, evidence_quote: "weekly reports", note: "" });
  const plan = [["Harbourline Foods", "Head of Marketing", [R("must", "strong"), R("must", "moderate"), R("must", "weak"), R("nice", "strong")]], ["Fernbrook Studio", "Social Media Lead", [R("must", "moderate"), R("must", "weak"), R("must", "moderate"), R("nice", "missing")]], ["Kestrel Outdoor", "CRM Executive", [R("must", "strong"), R("must", "moderate"), R("must", "moderate"), R("nice", "weak")]], ["Northwind Digital", "Content Marketing Manager", [R("must", "strong"), R("must", "strong"), R("must", "moderate"), R("nice", "moderate")]]] as const;
  const dirs = readdirSync(jobsDir).map((d) => ({ d, st: JSON.parse(readFileSync(path.join(jobsDir, d, "status.json"), "utf8")) })).sort((a, b) => a.st.created.localeCompare(b.st.created));
  let northDir = ""; dirs.forEach(({ d, st }, i) => { if (i === 3) northDir = d; const [company, role, reqs] = plan[i], W: Record<string, number> = { must: 3, nice: 1 }, C: Record<string, number> = { strong: 1, moderate: 0.6, weak: 0.25, missing: 0 };
    const total = reqs.reduce((n, r) => n + W[r.priority], 0), got = reqs.reduce((n, r) => n + W[r.priority] * C[r.rating], 0);
    const a = JSON.parse(readFileSync(path.join(jobsDir, d, "analysis.json"), "utf8")); const fit = Math.round((100 * got) / total); const texts = [["Head of Marketing at a Berlin food brand, on site, with no visa sponsorship. You can only work in the United Kingdom, so this one is out of reach.", "A senior on-site role in Berlin that cannot sponsor a visa. Worth skipping."], ["A social media role with duties you cover well, but the ad names no place, so whether you can take it is unclear.", "The work suits you, but ask where the job is based before you spend an evening on it."], ["A hybrid CRM role in Leeds that sits close to your email campaign work. Pay and level fit; a few tools are not in your profile.", "A solid match on the day-to-day. Check the CRM tool they use before you apply."], ["A hybrid content and email role in Leeds that sits close to what you do now. Pay, level and work mode all fit.", "A hybrid content and email role in Leeds that sits close to what you do now. Worth an evening."]];
    a.summary = texts[i][0]; writeFileSync(path.join(jobsDir, d, "coach-verdict.json"), JSON.stringify({ message: texts[i][1] }, null, 2));
    if (i === 3) { const note = "Dear hiring team,\n\nI am writing about the Content Marketing Manager role at Northwind Digital. I run weekly email campaigns for a retail brand and report on the results every week in Google Analytics.\n\nKind regards"; for (const f of ["cover-note.md", "cover-note-v1.md"]) writeFileSync(path.join(jobsDir, d, f), note); } a.company = company; a.role = role; a.requirements = reqs; a.fit_percent = fit; if (a.scores?.fit) a.scores.fit.percent = fit; writeFileSync(path.join(jobsDir, d, "analysis.json"), JSON.stringify(a, null, 2));
    writeFileSync(path.join(jobsDir, d, "status.json"), JSON.stringify({ ...st, company, role, fit: Math.round((100 * got) / total) }, null, 2)); });
  app = await electron.launch({ executablePath: exe, args: [], env, timeout: 90000 }); page = await app.firstWindow(); await page.setViewportSize({ width: 1180, height: 760 }).catch(() => undefined); await page.waitForSelector('[data-testid="main"]', { timeout: 60000 }); await sleep(1500);
  const top = page.locator('aside[aria-label="Jobs"] [data-testid="job-row"]').first();
  const openTop = async () => { await page.click('button[aria-label="New job"]'); await top.click(); await page.waitForSelector('[data-testid="scores"]'); await sleep(1500); };
  const nav = async (name: string) => { await page.click(`button[aria-label="${name}"]`); await sleep(700); };
  const setNav = async (name: string) => { await page.click('button[aria-label="Settings"]'); await page.click(`.set-nav-item:has-text("${name}")`); await sleep(700); };
  // the update banner shows for a while at the top of the New job page, so it is taken first
  await page.click('button[aria-label="New job"]'); await page.waitForSelector('[data-testid="update-banner"]', { timeout: 30000 }).catch(() => undefined); await sleep(400);
  const readmeShot = async (name: string, quality = 88, height = 1000, prep?: () => Promise<void>) => { if (!readme) return; await page.setViewportSize({ width: 1440, height }); await sleep(500); if (prep) await prep(); await page.mouse.move(2, 2); await page.screenshot({ path: path.join(readme, name), type: "jpeg", quality, scale: "device" }); await page.setViewportSize({ width: 1180, height: 760 }); await sleep(300); };
  let extrasDone = false;
  for (const mode of ["dark", "light"] as const) {
    await look(mode);
    await page.click('button[aria-label="New job"]'); await page.waitForSelector('[data-testid="new-job-form"]'); await sleep(900);
    await png(`new-job-${mode}`); await png(`update-banner-${mode}`); await page.click('[data-testid="update-later"]').catch(() => undefined); await sleep(400);
    await openTop(); await png(`job-page-scores-and-action-bar-${mode}`); await png(`sidebar-${mode}`);
    if (mode === "dark") await readmeShot("scores.jpg", 88, 1180);
    if (!extrasDone) { await page.click('[data-testid="build"]'); await page.waitForSelector('[data-testid="built"]', { timeout: 90000 }); await sleep(1200); await page.evaluate(() => document.querySelector(".main")!.scrollTo(0, 0)); await sleep(400); await readmeShot("cv-frame.jpg"); await page.click('[data-testid="extra-cover-note"]'); await page.waitForSelector('[data-testid="extra"]', { timeout: 60000 }); extrasDone = true;
      // the pretend Writer's words are replaced on disk by a realistic invented note, and the page is opened again
      for (const f of readdirSync(path.join(jobsDir, northDir)).filter((f) => /^cover-note/.test(f))) writeFileSync(path.join(jobsDir, northDir, f), "Dear hiring team,\n\nI am writing about the Content Marketing Manager role at Northwind Digital. I run weekly email campaigns for a retail brand and report on the results every week in Google Analytics.\n\nKind regards");
      for (const f of ["coach-cover-note.json", "coach-delivered.json"]) writeFileSync(path.join(jobsDir, northDir, f), JSON.stringify({ message: "Dear hiring team,\n\nI am writing about the Content Marketing Manager role at Northwind Digital. I run weekly email campaigns for a retail brand and report on the results every week in Google Analytics.\n\nKind regards" }, null, 2));
      await page.reload(); await page.waitForSelector('[data-testid="main"]'); await page.click('[data-testid="update-later"]').catch(() => undefined); await openTop(); await page.click('[data-testid="extra-cover-note"]'); await page.waitForSelector('[data-testid="extra"]'); }
    else { await page.click('[data-testid="extra-cover-note"]'); await page.waitForSelector('[data-testid="extra"]'); }
    await sleep(900); await page.locator('[data-testid="extra"]').scrollIntoViewIfNeeded(); await png(`job-page-extras-${mode}`); if (mode === "dark") { await page.locator('[data-testid="extras"]').scrollIntoViewIfNeeded(); await readmeShot("extras.jpg"); }
    await nav("My profile"); await page.click('[data-testid="view-talk"]'); await sleep(600); await page.fill('[data-testid="talk-input"]', "At Acme I grew sign-ups by 40%."); await page.click('[data-testid="talk-send"]'); await page.waitForSelector('[data-testid="proposal-card"]', { timeout: 60000 }); await sleep(800); await page.locator('[data-testid="talk"]').scrollIntoViewIfNeeded(); await page.evaluate(() => { const m = document.querySelector(".main")!, t = document.querySelector('[data-testid="talk"]')!; m.scrollTo(0, m.scrollTop + t.getBoundingClientRect().top - 90); }); await sleep(500); await png(`profile-talk-${mode}`); if (mode === "dark") await readmeShot("talk.jpg", 88, 1000, async () => { await page.evaluate(() => { const m = document.querySelector(".main")!, t = document.querySelector('[data-testid="talk"]')!; m.scrollTo(0, m.scrollTop + t.getBoundingClientRect().top - 90); }); await sleep(400); });
    await page.setViewportSize({ width: 820, height: 620 }); await sleep(500); await page.evaluate(() => { const m = document.querySelector(".main")!, t = document.querySelector('[data-testid="talk-input"]')!; m.scrollTo(0, m.scrollTop + t.getBoundingClientRect().top - 300); }); await sleep(400); await png(`profile-talk-820px-${mode}`); await page.setViewportSize({ width: 1180, height: 760 }); await sleep(400);
    if (mode === "light") await page.click('[data-testid="proposal-discard"]').catch(() => undefined);
    await page.click('[data-testid="view-edit"]'); await sleep(800); await png(`profile-see-and-edit-${mode}`); if (mode === "dark") await readmeShot("profile.jpg");
    for (const [label, file] of [["Hard facts", "hard-facts"], ["What I want", "what-i-want"]] as const) { await page.locator(`.dna-nav button:has-text("${label}")`).first().click(); await sleep(900); await png(`profile-${file}-${mode}`); }
    await setNav("AI"); await png(`settings-ai-${mode}`);
    await setNav("Your CVs"); await png(`settings-your-cvs-${mode}`);
    await setNav("Your data"); await png(`settings-your-data-${mode}`);
    await setNav("About"); await png(`settings-about-update-${mode}`);
    await nav("History"); await png(`history-${mode}`);
  }
  writeFileSync(path.join(evidence, "MANIFEST.md"), `# Redesign evidence\n\nCaptured from the packaged test app (pretend Claude, synthetic profile, invented jobs), 1180 x 760.\n\n` + made.map((m) => `- ${m}`).join("\n") + "\n");
  console.log("captured:\n" + made.join("\n"));
} finally { await app.close().catch(() => undefined); server.close(); }
