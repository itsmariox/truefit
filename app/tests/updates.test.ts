// The update check: version compare, the fetch against a pretend GitHub (a real local server), failure paths, the address allow-list, and the "nothing personal in the request" rule.
import http from "node:http";
import type { AddressInfo } from "node:net";
import { compareVersions, createUpdater, LATEST_API, LATEST_PATH, LIST_API, LIST_PATH, newestRelease, parseVersion, RELEASES_PAGE, safeReleaseUrl, type Fetch, type Release } from "../src/main/updates.ts";
let failures = 0; const check = (n: string, c: boolean) => { if (!c) failures++; console.log((c ? "PASS " : "FAIL ") + n); };
const v = (s: string) => parseVersion(s)!, cmp = (a: string, b: string) => compareVersions(v(a), v(b));

check("1. versions compare as numbers, not text (0.0.10 > 0.0.9, 1.0.0 > 0.99.99)", cmp("0.0.10", "0.0.9") === 1 && cmp("1.0.0", "0.99.99") === 1 && cmp("0.0.2", "v0.0.2") === 0 && cmp("0.0.1", "0.0.2") === -1);
check("2. a pre-release is below its release and pre-release parts compare by the semver rules", cmp("1.0.0-rc.1", "1.0.0") === -1 && cmp("1.0.0-rc.2", "1.0.0-rc.10") === -1 && cmp("1.0.0-alpha", "1.0.0-alpha.1") === -1 && cmp("1.0.0-1", "1.0.0-a") === -1);
check("3. things that are not versions are refused", ["", "latest", "1.2", "1.2.3.4", "01.2.3", "v1.2.x", "1.2.3-", "<script>", "9".repeat(40) + ".0.0"].every((s) => parseVersion(s) === null) && parseVersion(5) === null && parseVersion(undefined) === null);

const P = "https://github.com/itsmariox/truefit/releases/";
check("4. the address allow-list: only https github.com/itsmariox/truefit/releases/ is kept", safeReleaseUrl(`${P}download/v0.0.3/Truefit-mac-arm64.dmg`) !== null && safeReleaseUrl(`${P}tag/v0.0.3`) !== null);
const bad = ["http://github.com/itsmariox/truefit/releases/x", "https://github.com/itsmariox/truefit/issues/1", "https://github.com/itsmariox/truefit/releases", "https://github.com/other/truefit/releases/x", "https://github.com.evil.example/itsmariox/truefit/releases/x",
  "https://github.com@evil.example/itsmariox/truefit/releases/x", "https://github.com/itsmariox/truefit/releases/../../../evil/x", "https://github.com/itsmariox/truefit/releases/%2e%2e/%2e%2e/x", "https://evil.example/https://github.com/itsmariox/truefit/releases/", "javascript:alert(1)", "file:///etc/passwd", "https://github.com:444/itsmariox/truefit/releases/x", "https://user:pw@github.com/itsmariox/truefit/releases/x", " https://github.com/itsmariox/truefit/releases/x", "https://GITHUB.com/itsmariox/truefit/releases/x", "", 5, null];
check("5. everything else is refused (http, other repo, lookalike host, userinfo, port, dot-dot, other schemes, junk)", bad.every((u) => safeReleaseUrl(u) === null));

const rel = (tag: string, o: Record<string, unknown> = {}) => ({ tag_name: tag, draft: false, prerelease: false, html_url: `${P}tag/${tag}`, assets: [{ name: `Truefit-${tag.slice(1)}-unsigned.dmg`, browser_download_url: `${P}download/${tag}/Truefit-${tag.slice(1)}-unsigned.dmg` }, { name: "Truefit-mac-arm64.dmg", browser_download_url: `${P}download/${tag}/Truefit-mac-arm64.dmg` }, { name: "SHA256SUMS.txt", browser_download_url: `${P}download/${tag}/SHA256SUMS.txt` }], ...o });
const list = [rel("v0.0.3-rc.1", { prerelease: true }), rel("v0.0.9", { draft: true }), rel("v0.0.2"), rel("v0.0.3"), rel("v0.0.1")];
const rl = (x: Release | null | "bad"): Release | null => (x === "bad" ? null : x); // the list feed is used by pre-release apps; these checks read its picking rules
const n1 = rl(newestRelease(list, v("0.0.2")));
check("6. the newest STABLE release wins; drafts and pre-releases are ignored for a normal app; the stable-name DMG is the download", n1?.version.patch === 3 && !n1.version.pre.length && n1.url === `${P}download/v0.0.3/Truefit-mac-arm64.dmg`);
check("7. a pre-release app also follows pre-releases (never drafts)", rl(newestRelease([rel("v0.0.3-rc.1", { prerelease: true }), rel("v0.0.9", { draft: true })], v("0.0.3-rc.0")))?.version.pre.join(".") === "rc.1");
check("8. without a safe DMG address the release page is used, and without that the releases page", rl(newestRelease([rel("v1.0.0", { assets: [{ name: "x.dmg", browser_download_url: "https://evil.example/x.dmg" }] })], v("0.0.1")))?.url === `${P}tag/v1.0.0` && rl(newestRelease([rel("v1.0.0", { assets: [], html_url: "https://evil.example/" })], v("0.0.1")))?.url === RELEASES_PAGE);
check("9. odd answers are \"bad\" (a failed check), never a throw and never \"nothing new\"; an empty list is fine (nothing published)", [null, {}, "x", 5, [null, 5, { tag_name: 1 }, { tag_name: "v9.9.9" }, { tag_name: "v9.9.9", draft: false }]].every((x) => newestRelease(x, v("0.0.1")) === "bad") && newestRelease([], v("0.0.1")) === null);

// ---- a pretend GitHub on localhost ----
type Seen = { url: string; headers: http.IncomingHttpHeaders; method: string };
let seen: Seen[] = [], mode: "ok" | "limit" | "junk" | "slow" | "notfound" = "ok", body: unknown = list, latest: unknown = rel("v0.0.3");
const server = http.createServer((req, res) => {
  seen.push({ url: req.url ?? "", headers: req.headers, method: req.method ?? "" });
  if (mode === "slow") return; // never answers
  if (mode === "limit") { res.writeHead(403, { "content-type": "application/json" }); return void res.end('{"message":"API rate limit exceeded"}'); }
  if (mode === "notfound") { res.writeHead(404); return void res.end("{}"); }
  res.writeHead(200, { "content-type": "application/json" }); res.end(mode === "junk" ? "<html>not json" : JSON.stringify((req.url ?? "").startsWith(LATEST_PATH) ? latest : body));
});
await new Promise<void>((r) => server.listen(0, "127.0.0.1", r)); const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
const opened: string[] = [], logs: string[] = [];
const mk = (current: string, o: { timeoutMs?: number; fetch?: Fetch } = {}) => createUpdater({ current, fetch: o.fetch ?? ((u, i) => fetch(u, i)), apiBase: base, openExternal: (u) => { opened.push(u); }, log: (l) => logs.push(l), now: () => new Date("2026-11-27T10:00:00Z"), timeoutMs: o.timeoutMs });
try {
  const u1 = mk("0.0.2"); const s1 = await u1.check();
  check("10. a newer release is found: available, with its version and the check time", s1.result === "available" && s1.latest === "0.0.3" && s1.current === "0.0.2" && s1.checkedAt === "2026-11-27T10:00:00.000Z" && u1.status().latest === "0.0.3");
  const r = seen[0];
  check("11. the request is ONE GET with exactly these headers (a generic user agent with the app version, no cookie, no login, no id) and the fixed path and query", seen.length === 1 && r.method === "GET" && r.url === "/repos/itsmariox/truefit/releases/latest" && r.headers["user-agent"] === "Truefit-Updater/0.0.2" && r.headers.accept === "application/vnd.github+json" && r.headers["x-github-api-version"] === "2022-11-28"
    && !("cookie" in r.headers) && !("authorization" in r.headers) && Object.keys(r.headers).sort().join() === ["accept", "accept-encoding", "accept-language", "connection", "host", "sec-fetch-mode", "user-agent", "x-github-api-version"].filter((k) => k in r.headers).sort().join());
  const sent: { url: string; headers: Record<string, string> }[] = [];
  await createUpdater({ current: "0.0.2", fetch: async (url, init) => { sent.push({ url, headers: init.headers }); return { ok: true, status: 200, json: async () => [] }; }, openExternal: () => undefined }).check();
  check("12. with no override the exact address is the GitHub API for itsmariox/truefit and the headers are exactly three", sent.length === 1 && sent[0].url === "https://api.github.com/repos/itsmariox/truefit/releases/latest" && sent[0].url === LATEST_API && JSON.stringify(Object.entries(sent[0].headers).sort()) === JSON.stringify([["Accept", "application/vnd.github+json"], ["User-Agent", "Truefit-Updater/0.0.2"], ["X-GitHub-Api-Version", "2022-11-28"]]));
  check("13. nothing personal: the address and headers hold no profile, job, name, key or id", !/profile|job|cv|name|email|key|token|uuid|id=/i.test(sent[0].url.replace("itsmariox", "")) && !Object.keys(sent[0].headers).some((k) => /cookie|auth|id/i.test(k.replace("Accept", ""))));
  check("14. up to date when the newest is the same or older", (await mk("0.0.3").check()).result === "up_to_date" && (await mk("0.5.0").check()).result === "up_to_date");
  check("15. a version in the running app that can't be read is a quiet failure, not a crash", (await mk("dev").check()).result === "failed");

  mode = "limit"; check("16. rate-limited (403) is a silent failure", (await mk("0.0.2").check()).result === "failed");
  mode = "notfound"; check("17. not found (404) is a silent failure", (await mk("0.0.2").check()).result === "failed");
  mode = "junk"; check("18. bad JSON is a silent failure", (await mk("0.0.2").check()).result === "failed");
  mode = "ok"; check("19. offline (nothing listens) is a silent failure", (await createUpdater({ current: "0.0.2", fetch: (u, i) => fetch(u, i), apiBase: "http://127.0.0.1:1", openExternal: () => undefined, timeoutMs: 2000 }).check()).result === "failed");
  mode = "slow"; const t0 = Date.now(); const slow = await mk("0.0.2", { timeoutMs: 300 }).check();
  check("20. a slow server is cut off at the timeout (and the default is 5 seconds)", slow.result === "failed" && Date.now() - t0 < 3000 && (await import("../src/main/updates.ts")).TIMEOUT_MS === 5000);
  mode = "ok";
  check("21. a failure keeps no stack, path or answer in the status or the log", logs.every((l) => /^update check: \w+( \([\w ]+\))?$/.test(l)));
  const keep = mk("0.0.2"); await keep.check(); mode = "limit"; const after = await keep.check();
  check("22. after a failed later check the status says failed (the banner then goes) and never throws", after.result === "failed" && after.latest === null);

  mode = "ok"; const u2 = mk("0.0.2"); await u2.check(); const ok1 = await u2.open();
  check("23. Download opens the DMG of the release the check found (the page never supplies an address)", ok1 && opened.at(-1) === `${P}download/v0.0.3/Truefit-mac-arm64.dmg`);
  latest = rel("v0.0.3", { assets: [{ name: "x.dmg", browser_download_url: "https://evil.example/x.dmg" }], html_url: "http://evil.example/" }); const u3 = mk("0.0.2"); await u3.check(); await u3.open();
  check("24. an unsafe address in the answer falls back to the releases page", opened.at(-1) === RELEASES_PAGE);
  const u4 = mk("0.0.2"); await u4.open();
  check("25. with nothing found, Download opens the releases page", opened.at(-1) === RELEASES_PAGE);
  const u5 = createUpdater({ current: "0.0.2", fetch: (u, i) => fetch(u, i), apiBase: base, openExternal: () => { throw new Error("no browser"); } });
  check("26. a browser that can't open is a quiet 'not opened'", (await u5.open()) === false);
  latest = rel("v0.0.3"); seen = [];
  const both = mk("0.0.2"); await Promise.all([both.check(), both.check()]);
  check("27. two checks at once make ONE request", seen.length === 1);

  // ---- regressions (review fixes) ----
  seen = []; latest = rel("v0.0.3"); body = Array.from({ length: 12 }, (_, i) => rel(`v0.0.9-beta.${i}`, { prerelease: true })); // twelve newer pre-releases, the newest stable is not in the first ten of the list
  const stable = await mk("0.0.2").check();
  check("28. a stable app asks the latest-stable endpoint, so many newer pre-releases cannot hide the newest stable release", stable.result === "available" && stable.latest === "0.0.3" && seen.length === 1 && seen[0].url === LATEST_PATH && !seen[0].url.includes("per_page"));
  seen = []; body = [...Array.from({ length: 12 }, (_, i) => rel(`v0.0.3-rc.${i}`, { prerelease: true })), rel("v0.0.2"), rel("v0.0.4-rc.1", { draft: true, prerelease: true })];
  const pre = await mk("0.0.3-rc.0").check();
  check("29. a pre-release app asks the list (100 newest) and takes the highest version: pre-releases count, drafts never", pre.result === "available" && pre.latest === "0.0.3-rc.11" && seen.length === 1 && seen[0].url === LIST_PATH && LIST_API.endsWith("per_page=100"));
  const wrong: [string, unknown][] = [["an array where an object is expected", [rel("v0.0.3")]], ["an empty object", {}], ["a missing tag_name", { draft: false, prerelease: false, assets: [] }], ["an error message with status 200", { message: "Not Found" }], ["a tag that is not a version", rel("nightly")], ["null", null], ["a draft", rel("v0.0.3", { draft: true })], ["a pre-release", rel("v0.0.3-rc.1", { prerelease: true })], ["no draft/prerelease flags", { tag_name: "v0.0.3" }]];
  for (const [what, x] of wrong) { latest = x; const st = await mk("0.0.2").check(); check(`30. latest endpoint answers 200 with ${what}: FAILED, not "up to date"`, st.result === "failed" && st.latest === null); }
  latest = rel("v0.0.3");
  for (const [what, x] of [["an object where an array is expected", rel("v0.0.3-rc.1", { prerelease: true })], ["a list with no release in it", [{ nothing: 1 }, "x"]], ["null", null]] as [string, unknown][]) { body = x; check(`31. list feed (pre-release app) answers 200 with ${what}: FAILED`, (await mk("0.0.3-rc.0").check()).result === "failed"); }
  body = []; check("32. an empty list (nothing published yet) is a clean 'up to date' for a pre-release app", (await mk("0.0.3-rc.0").check()).result === "up_to_date");
} finally { server.close(); }
process.exit(failures ? 1 : 0);
