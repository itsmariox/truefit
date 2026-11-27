// The update check. Truefit asks GitHub for the latest release when it starts and once a day. The request is one GET with no login, no cookie and nothing about the user or their jobs:
// GitHub sees the IP address and the app version (in the User-Agent). Any failure (offline, rate limit, bad answer, slow answer) is silent: it is remembered as "failed" and never blocks the app.
// Pure logic with an injected fetch, so tests run it against a fake server. Nothing here imports Electron.
export const REPO = "itsmariox/truefit";
export const RELEASES_API = `https://api.github.com/repos/${REPO}/releases?per_page=10`;
export const RELEASES_PAGE = `https://github.com/${REPO}/releases/`;
export const TIMEOUT_MS = 5000, DAY_MS = 24 * 60 * 60 * 1000;

export type Version = { major: number; minor: number; patch: number; pre: string[] };
const SEMVER = /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z.-]+)?$/;
export const parseVersion = (s: unknown): Version | null => {
  if (typeof s !== "string" || s.length > 64) return null;
  const m = SEMVER.exec(s.trim()); if (!m) return null;
  const n = [m[1], m[2], m[3]].map(Number); if (!n.every(Number.isSafeInteger)) return null;
  return { major: n[0], minor: n[1], patch: n[2], pre: m[4] ? m[4].split(".") : [] };
};
export const showVersion = (v: Version) => `${v.major}.${v.minor}.${v.patch}${v.pre.length ? `-${v.pre.join(".")}` : ""}`;
// Semver precedence: numbers first; a version with a pre-release part is lower than the same without; pre-release parts compare one by one (numbers as numbers, numbers below words).
export function compareVersions(a: Version, b: Version): number {
  for (const k of ["major", "minor", "patch"] as const) if (a[k] !== b[k]) return a[k] < b[k] ? -1 : 1;
  if (!a.pre.length || !b.pre.length) return a.pre.length === b.pre.length ? 0 : a.pre.length ? -1 : 1;
  for (let i = 0; i < Math.max(a.pre.length, b.pre.length); i++) {
    const x = a.pre[i], y = b.pre[i]; if (x === undefined) return -1; if (y === undefined) return 1; if (x === y) continue;
    const xn = /^\d+$/.test(x), yn = /^\d+$/.test(y);
    if (xn && yn) return Number(x) < Number(y) ? -1 : 1; if (xn !== yn) return xn ? -1 : 1; return x < y ? -1 : 1;
  }
  return 0;
}

// Only an HTTPS address on github.com under this project's releases is ever opened; anything else falls back to the releases page.
export function safeReleaseUrl(url: unknown): string | null {
  if (typeof url !== "string" || !url.startsWith(RELEASES_PAGE)) return null;
  try { const u = new URL(url); return u.protocol === "https:" && u.host === "github.com" && !u.username && !u.password && u.pathname.startsWith(`/${REPO}/releases/`) ? u.href : null; } catch { return null; }
}

export type Release = { version: Version; url: string };
// The newest usable release. Drafts are never used. A pre-release is used only when the RUNNING app is itself a pre-release (testers on a pre-release follow pre-releases; everyone else only sees stable ones).
// The download is the .dmg asset (the stable-name copy first), else the release page; both only if they pass the address allow-list, else the releases page.
export function newestRelease(list: unknown, running: Version): Release | null {
  if (!Array.isArray(list)) return null;
  let best: Release | null = null;
  for (const r of list) {
    if (!r || typeof r !== "object" || (r as { draft?: unknown }).draft !== false) continue;
    const rel = r as { prerelease?: unknown; tag_name?: unknown; html_url?: unknown; assets?: unknown };
    if (typeof rel.prerelease !== "boolean" || (rel.prerelease && !running.pre.length)) continue;
    const v = parseVersion(rel.tag_name); if (!v || (!rel.prerelease && v.pre.length)) continue;
    if (best && compareVersions(v, best.version) <= 0) continue;
    const dmgs = (Array.isArray(rel.assets) ? rel.assets : []).filter((a): a is { name: string; browser_download_url: string } => !!a && typeof a.name === "string" && /\.dmg$/i.test(a.name) && typeof a.browser_download_url === "string");
    const pick = dmgs.find((a) => a.name === "Truefit-mac-arm64.dmg") ?? dmgs.find((a) => a.name.endsWith("-unsigned.dmg")) ?? dmgs[0];
    best = { version: v, url: safeReleaseUrl(pick?.browser_download_url) ?? safeReleaseUrl(rel.html_url) ?? RELEASES_PAGE };
  }
  return best;
}

export type UpdateStatus = { current: string; result: "none" | "up_to_date" | "available" | "failed"; checkedAt: string | null; latest: string | null };
export type Fetch = (url: string, init: { headers: Record<string, string>; signal: AbortSignal }) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;
type Deps = { current: string; fetch: Fetch; now?: () => Date; log?: (line: string) => void; apiUrl?: string; timeoutMs?: number; openExternal: (url: string) => Promise<void> | void };

export function createUpdater(d: Deps) {
  const now = () => d.now?.() ?? new Date(), cur = parseVersion(d.current);
  let status: UpdateStatus = { current: d.current, result: "none", checkedAt: null, latest: null }, target: string | null = null, inFlight: Promise<UpdateStatus> | null = null, timer: ReturnType<typeof setInterval> | null = null;
  const done = (result: UpdateStatus["result"], latest: Release | null, why = "") => { status = { current: d.current, result, checkedAt: now().toISOString(), latest: latest ? showVersion(latest.version) : null }; target = latest?.url ?? null; d.log?.(`update check: ${result}${why ? ` (${why})` : ""}`); return status; };
  async function run(): Promise<UpdateStatus> {
    if (!cur) return done("failed", null, "own version unreadable");
    try {
      // Exactly this: one GET, these three headers. No cookie, no login, nothing about the user, their profile or jobs.
      const res = await d.fetch(d.apiUrl ?? RELEASES_API, { headers: { Accept: "application/vnd.github+json", "User-Agent": `Truefit-Updater/${d.current}`, "X-GitHub-Api-Version": "2022-11-28" }, signal: AbortSignal.timeout(d.timeoutMs ?? TIMEOUT_MS) });
      if (!res.ok) return done("failed", null, `http ${res.status}`);
      const best = newestRelease(await res.json(), cur);
      return best && compareVersions(best.version, cur) > 0 ? done("available", best) : done("up_to_date", null);
    } catch (e) { return done("failed", null, e instanceof Error ? e.name : "error"); }
  }
  const check = () => (inFlight ??= run().finally(() => { inFlight = null; }));
  return {
    check,
    status: (): UpdateStatus => status,
    // Opens the download of the release found by the last check, never an address from the page. Allow-listed again here; anything else opens the releases page.
    open: async (): Promise<boolean> => { const u = safeReleaseUrl(target) ?? RELEASES_PAGE; try { await d.openExternal(u); return true; } catch { return false; } },
    start: (onChange?: (s: UpdateStatus) => void) => { const go = () => void check().then((st) => onChange?.(st)); go(); timer = setInterval(go, DAY_MS); timer.unref?.(); },
    stop: () => { if (timer) clearInterval(timer); timer = null; },
  };
}
