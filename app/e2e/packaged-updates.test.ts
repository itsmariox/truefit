// The update check in the REAL packaged test app, against a pretend GitHub on localhost (CVAPP_UPDATE_API, test build only). Proves: the banner appears with the right words, the About row
// shows the last check, the request that left the app is exactly the expected one, "Not now" hides the banner, a failing server is silent, and takes real screenshots into <repo>/.evidence/.
// Needs a screen. Run: npm run e2e:packaged (it follows the main packaged test).
import { _electron as electron } from "playwright-core";
import { existsSync, mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
const appDir = path.join(path.dirname(fileURLToPath(import.meta.url)), ".."), evidence = path.join(appDir, "..", ".evidence"), bundle = path.join(appDir, "dist", "test", `Truefit-darwin-${process.arch}`, "Truefit.app"), exe = path.join(bundle, "Contents", "MacOS", "Truefit");
let failures = 0; const check = (n: string, c: boolean, extra = "") => { if (!c) failures++; console.log((c ? "PASS " : "FAIL ") + n + (c ? "" : "  " + extra)); };
if (!existsSync(exe)) { console.error("build the test bundle first: node scripts/package.ts --test"); process.exit(2); }
mkdirSync(evidence, { recursive: true });
const P = "https://github.com/itsmariox/truefit/releases/", appVersion = JSON.parse(readFileSync(path.join(appDir, "package.json"), "utf8")).version as string;
const newer = [{ tag_name: "v9.9.9", draft: false, prerelease: false, html_url: `${P}tag/v9.9.9`, assets: [{ name: "Truefit-mac-arm64.dmg", browser_download_url: `${P}download/v9.9.9/Truefit-mac-arm64.dmg` }] }, { tag_name: "v0.0.1", draft: false, prerelease: false, html_url: `${P}tag/v0.0.1`, assets: [] }];
const seen: { url: string; headers: http.IncomingHttpHeaders }[] = []; let failMode = false;
const server = http.createServer((req, res) => { seen.push({ url: req.url ?? "", headers: req.headers }); if (failMode) { res.writeHead(403); return void res.end("{}"); } res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify(newer)); });
await new Promise<void>((r) => server.listen(0, "127.0.0.1", r)); const api = `http://127.0.0.1:${(server.address() as AddressInfo).port}/repos/itsmariox/truefit/releases?per_page=10`;
const launch = async () => {
  const data = mkdtempSync(path.join(os.tmpdir(), "cvapp-pkg-upd-")), env = { ...process.env, CVAPP_USER_DATA: data, CVAPP_APP_NAME: "CVAppPkg", CVAPP_UPDATE_API: api } as Record<string, string>; delete env.ELECTRON_RUN_AS_NODE;
  const app = await electron.launch({ executablePath: exe, args: [], env, timeout: 90000 }), page = await app.firstWindow();
  await page.waitForSelector('[data-testid="onboarding"]', { timeout: 60000 });
  await page.evaluate(() => (window as any).cvapp.invoke("settings:set", { patch: { onboardingDone: true } })); await page.reload(); await page.waitForSelector('[data-testid="main"]', { timeout: 60000 });
  return { app, page };
};
const toAbout = async (page: any) => { await page.click('button[aria-label="Settings"]'); await page.click('.set-nav-item:has-text("About")'); await page.waitForSelector('[data-testid="update-status"]'); };
try {
  { // 1. a newer version exists
    const { app, page } = await launch();
    try {
      await page.waitForSelector('[data-testid="update-banner"]', { timeout: 30000 });
      const text = (await page.textContent('[data-testid="update-banner"]')) ?? "";
      check("a newer release shows 'Update available: v9.9.9' with the approve-again note, in the real window", /Update available: v9\.9\.9/.test(text) && /macOS will ask you to approve Truefit again \(Open Anyway\), like the first time\. Your profile and jobs stay\./.test(text), text);
      await page.screenshot({ path: path.join(evidence, "update-banner.png") });
      const r = seen[0];
      check("exactly one request left the app: GET with the fixed path, a generic user agent with the app version, and no cookie or login", seen.length === 1 && r.url === "/repos/itsmariox/truefit/releases?per_page=10" && r.headers["user-agent"] === `Truefit-Updater/${appVersion}` && r.headers.accept === "application/vnd.github+json" && !r.headers.cookie && !r.headers.authorization, JSON.stringify(r));
      await toAbout(page);
      const row = (await page.textContent('[data-testid="update-status"]')) ?? "", about = (await page.textContent("main")) ?? "";
      check("Settings > About shows the version, the last check and the disclosure", /Version 9\.9\.9 is available\. Checked /.test(row) && about.includes(`Version ${appVersion}`) && about.includes("Truefit asks GitHub for the latest version when it starts and once a day. GitHub sees your IP address and the app version. Nothing about you or your jobs is sent."), row);
      await page.screenshot({ path: path.join(evidence, "update-about.png") });
      check("the old 'update check' switch is gone from Settings", !/update check|check for updates/i.test(await page.textContent("main") ?? "") && !(await page.evaluate(() => (window as any).cvapp.invoke("settings:get"))).data?.updateCheck);
      await page.click('button[aria-label="New job"]'); await page.waitForSelector('[data-testid="update-later"]'); await page.click('[data-testid="update-later"]');
      check("'Not now' hides the banner for this run", (await page.locator('[data-testid="update-banner"]').count()) === 0);
    } finally { await app.close(); }
  }
  { // 2. the server fails: silent
    failMode = true; seen.length = 0;
    const { app, page } = await launch();
    try {
      await page.waitForFunction(() => (window as any).cvapp.invoke("updates:status").then((r: any) => r.ok && r.data.result === "failed"), null, { timeout: 30000 });
      await toAbout(page);
      check("a failing check is silent: no banner, the app works, About says it could not check", (await page.locator('[data-testid="update-banner"]').count()) === 0 && /Couldn't check for updates/.test((await page.textContent('[data-testid="update-status"]')) ?? ""));
      await page.screenshot({ path: path.join(evidence, "update-about-failed.png") });
    } finally { await app.close(); }
  }
} finally { server.close(); }
console.log(failures ? `\n${failures} FAILED` : "\nall update e2e checks passed"); process.exit(failures ? 1 : 0);
