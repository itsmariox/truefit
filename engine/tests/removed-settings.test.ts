// v0.0.2: settings that earlier versions stored and this one removed (notifications, the subscription notices, the monthly spend limit, the API-key way to connect) are
// ignored and dropped at start-up WITHOUT error, and an export made by v0.0.1 that still carries them restores normally.
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
const dir = path.dirname(fileURLToPath(import.meta.url));
const { openDb } = await import("../src/store/db.ts");
const { migrate } = await import("../src/store/migrate.ts");
const { MIGRATIONS } = await import("../src/store/schema.ts");
const { getSettings, setSettings, dropRemovedSettings, defaultSettings } = await import("../src/store/settings-store.ts");
const { saveProfile } = await import("../src/store/profile-store.ts");
const { createAccess } = await import("../src/access/access.ts");
const { MemorySecretStore } = await import("../src/store/secrets.ts");
const X = await import("../src/store/export.ts");
let failures = 0;
const ok = (n: string, c: boolean) => { if (!c) failures++; console.log((c ? "PASS " : "FAIL ") + n); };
const NOW = new Date("2026-11-27T12:00:00Z");
const db0 = () => { const d = openDb(":memory:"); migrate(d, MIGRATIONS); return d; };
const OLD: Record<string, unknown> = { "notify.analysed": false, "notify.cvReady": true, "notify.needsInput": false, "notify.failed": true, "claude.noticeAcceptedAt": "2026-11-01T10:00:00.000Z", "openai.noticeAcceptedAt": "2026-11-02T10:00:00.000Z", "spend.monthlyCapUsd": 25 };
const seed = (d: ReturnType<typeof db0>, extra: Record<string, unknown> = {}) => { for (const [k, v] of Object.entries({ ...OLD, ...extra })) d.run("INSERT INTO settings(key, value, updated_at) VALUES (?, ?, ?)", k, JSON.stringify(v), NOW.toISOString()); };
const keys = (d: ReturnType<typeof db0>) => d.all<{ key: string }>("SELECT key FROM settings").map((r) => r.key);

{ // reading never fails, and an old API-key mode reads as "nothing connected yet"
  const d = db0(); seed(d, { "claude.mode": "apiKey", tone: "concise" });
  const g = getSettings(d);
  ok("old stored values for removed settings are ignored when reading: no error, the other settings come through, and the old 'apiKey' mode reads as not connected", g.settings.tone === "concise" && g.settings["claude.mode"] === null && !("notify.failed" in g.settings) && !("spend.monthlyCapUsd" in g.settings) && !("claude.noticeAcceptedAt" in g.settings));
  const dropped = dropRemovedSettings(d);
  ok("at start-up the removed rows are DELETED (all seven, and the invalid mode), the rest stay", dropped.length === 8 && keys(d).sort().join() === "tone" && getSettings(d).settings.tone === "concise");
  ok("dropping is safe to repeat: the second start-up finds nothing", dropRemovedSettings(d).length === 0);
  const access = createAccess({ db: d, secrets: new MemorySecretStore(), run: async () => { throw new Error("must not be asked"); } });
  ok("a user who had an API key now sees 'Connect' (not chosen), without asking the Claude program and without a crash", (await access.state()).kind === "not_chosen");
  d.close();
}
{ // a good mode is kept
  const d = db0(); seed(d, { "claude.mode": "subscription" }); dropRemovedSettings(d);
  ok("a connected subscription stays connected through the clean-up", getSettings(d).settings["claude.mode"] === "subscription" && keys(d).join() === "claude.mode");
  ok("the removed settings cannot be written any more (the patch is refused whole)", !setSettings(d, { "notify.failed": true } as never, NOW).ok && !setSettings(d, { "spend.monthlyCapUsd": 5 } as never, NOW).ok && !setSettings(d, { "claude.mode": "apiKey" } as never, NOW).ok);
  ok("the defaults have none of the removed keys", Object.keys(defaultSettings()).every((k) => !/^notify\.|noticeAcceptedAt|spend\./.test(k)));
  d.close();
}
{ // an export made by v0.0.1 restores
  const root = mkdtempSync(path.join(os.tmpdir(), "cvapp-rs-")); mkdirSync(path.join(root, "ja")); mkdirSync(path.join(root, "jb"));
  const A = db0(), B = db0(); saveProfile(A, JSON.parse(readFileSync(path.join(dir, "fixtures", "profile-priya.json"), "utf8")), NOW); setSettings(A, { tone: "concise" }, NOW);
  const z = path.join(root, "new.zip"), old = path.join(root, "old.zip");
  await X.exportAll(A, path.join(root, "ja"), z, { now: NOW });
  const files = unzipSync(new Uint8Array(readFileSync(z))), settings = JSON.parse(strFromU8(files["settings.json"])); Object.assign(settings, OLD);
  files["settings.json"] = strToU8(JSON.stringify(settings, null, 2));
  const man = JSON.parse(strFromU8(files["cvapp-export.json"])); const f = man.files.find((x: { path: string }) => x.path === "settings.json"); f.size = files["settings.json"].length; f.sha256 = createHash("sha256").update(files["settings.json"]).digest("hex"); files["cvapp-export.json"] = strToU8(JSON.stringify(man, null, 2));
  writeFileSync(old, zipSync(files));
  const imp = await X.importExport({ zipFile: old, db: B, jobsDir: path.join(root, "jb"), backupsDir: path.join(root, "bk"), now: NOW, confirmReplace: true });
  ok("an export made by v0.0.1 that still holds notify.*, the notice dates and the spend limit restores without error, the removed keys are skipped and the others come across", imp.ok && getSettings(B).settings.tone === "concise" && keys(B).every((k) => !/^notify\.|noticeAcceptedAt|spend\./.test(k)));
  A.close(); B.close(); rmSync(root, { recursive: true, force: true });
}
console.log(failures === 0 ? "\nall removed-settings tests passed" : `\n${failures} removed-settings test(s) FAILED`);
process.exit(failures === 0 ? 0 : 1);
