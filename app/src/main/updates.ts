// The update check. Truefit asks GitHub for the latest release when it starts and once a day. The request is one GET with no login, no cookie and nothing about the user or their jobs:
// GitHub sees the IP address and the app version (in the User-Agent). Any failure (offline, rate limit, bad answer, slow answer) is silent: it is remembered as "failed" and never blocks the app.
// Pure logic with an injected fetch, so tests run it against a fake server. Nothing here imports Electron.
export const REPO = "itsmariox/truefit";
export const API_BASE = "https://api.github.com";
// Which release feed is asked (the pre-release policy):
//  - a STABLE app asks GitHub's own "latest release" endpoint, which never returns a draft or a pre-release, however many pre-releases were published after the newest stable one;
//  - a PRE-RELEASE app (its version has a "-" part) asks the list of releases (the 100 newest, one page) and takes the highest version, drafts excluded. More than 100 releases newer than the newest wanted one are not looked through.
// "Latest" is the newest stable release GitHub knows by creation date; the answer is only used when its version is higher than the running app's.
export const LATEST_PATH = `/repos/${REPO}/releases/latest`, LIST_PATH = `/repos/${REPO}/releases?per_page=100`;
export const LATEST_API = API_BASE + LATEST_PATH, LIST_API = API_BASE + LIST_PATH;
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
const downloadFor = (rel: { html_url?: unknown; assets?: unknown }): string => {
  const dmgs = (Array.isArray(rel.assets) ? rel.assets : []).filter((a): a is { name: string; browser_download_url: string } => !!a && typeof a.name === "string" && /\.dmg$/i.test(a.name) && typeof a.browser_download_url === "string");
  const pick = dmgs.find((a) => a.name === "Truefit-mac-arm64.dmg") ?? dmgs.find((a) => a.name.endsWith("-unsigned.dmg")) ?? dmgs[0];
  return safeReleaseUrl(pick?.browser_download_url) ?? safeReleaseUrl(rel.html_url) ?? RELEASES_PAGE; // the stable-name DMG first, else any DMG, else the release page, else the releases page (each only if it passes the allow-list)
};
// "bad" = the answer is not shaped like a release (no text tag_name, or draft/prerelease not true/false): that is a failed check, never "up to date".
// null = a well-formed release that must not be offered (a draft, a pre-release for a stable app, a tag that says pre-release while GitHub says stable).
export function parseRelease(r: unknown, running: Version): Release | null | "bad" {
  if (!r || typeof r !== "object") return "bad";
  const rel = r as { draft?: unknown; prerelease?: unknown; tag_name?: unknown; html_url?: unknown; assets?: unknown };
  const v = parseVersion(rel.tag_name);
  if (!v || typeof rel.draft !== "boolean" || typeof rel.prerelease !== "boolean") return "bad";
  if (rel.draft || (rel.prerelease && !running.pre.length) || (!rel.prerelease && v.pre.length)) return null;
  return { version: v, url: downloadFor(rel) };
}
// The list feed (pre-release apps): the highest usable version. An empty list is fine (nothing published); a non-empty list with nothing shaped like a release is "bad".
export function newestRelease(list: unknown, running: Version): Release | null | "bad" {
  if (!Array.isArray(list)) return "bad";
  let best: Release | null = null, shaped = 0;
  for (const r of list) { const x = parseRelease(r, running); if (x === "bad") continue; shaped++; if (x && (!best || compareVersions(x.version, best.version) > 0)) best = x; }
  return list.length > 0 && shaped === 0 ? "bad" : best;
}

export type UpdateStatus = { current: string; result: "none" | "up_to_date" | "available" | "failed"; checkedAt: string | null; latest: string | null };
export type Fetch = (url: string, init: { headers: Record<string, string>; signal: AbortSignal }) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;
type Deps = { current: string; fetch: Fetch; now?: () => Date; log?: (line: string) => void; apiBase?: string; timeoutMs?: number; openExternal: (url: string) => Promise<void> | void };

export function createUpdater(d: Deps) {
  const now = () => d.now?.() ?? new Date(), cur = parseVersion(d.current);
  let status: UpdateStatus = { current: d.current, result: "none", checkedAt: null, latest: null }, target: string | null = null, inFlight: Promise<UpdateStatus> | null = null, timer: ReturnType<typeof setInterval> | null = null;
  const done = (result: UpdateStatus["result"], latest: Release | null, why = "") => { status = { current: d.current, result, checkedAt: now().toISOString(), latest: latest ? showVersion(latest.version) : null }; target = latest?.url ?? null; d.log?.(`update check: ${result}${why ? ` (${why})` : ""}`); return status; };
  async function run(): Promise<UpdateStatus> {
    if (!cur) return done("failed", null, "own version unreadable");
    try {
      // Exactly this: one GET, these three headers. No cookie, no login, nothing about the user, their profile or jobs.
      const url = (d.apiBase ?? API_BASE) + (cur.pre.length ? LIST_PATH : LATEST_PATH);
      const res = await d.fetch(url, { headers: { Accept: "application/vnd.github+json", "User-Agent": `Truefit-Updater/${d.current}`, "X-GitHub-Api-Version": "2022-11-28" }, signal: AbortSignal.timeout(d.timeoutMs ?? TIMEOUT_MS) });
      if (!res.ok) return done("failed", null, `http ${res.status}`);
      const body = await res.json(), best = cur.pre.length ? newestRelease(body, cur) : parseRelease(body, cur);
      if (best === "bad") return done("failed", null, "unexpected answer");
      if (!cur.pre.length && best === null) return done("failed", null, "unexpected answer"); // the latest-stable endpoint never answers with a draft or pre-release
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
