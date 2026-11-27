// v0.0.2 upgrade: an install that holds a legacy API key (Claude AND OpenAI), a saved ChatGPT plan sign-in and a Telegram bot token, on the REAL file-backed secret store with a fake
// cipher standing in for the ONE shared Keychain key. After the app starts: the API-key files are gone, the app says "Connect Claude" / "Connect ChatGPT" without a crash, and after a
// RESTART the plan sign-in and the Telegram token still decrypt and work. The Keychain key is never removed or replaced.
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { startApp } from "../src/main/core/app-core.ts";
import { SafeStorageSecretStore, type SafeStorageLike } from "../src/main/core/secret-store.ts";
import { SECRET_NAMES, LEGACY_SECRET_NAMES } from "../../engine/src/store/secrets.ts";
import { PLAN_SCOPE } from "../../engine/src/access/openai-plan.ts";
import { rig } from "./core-rig.ts";
let failures = 0;
const ok = (n: string, c: boolean) => { if (!c) failures++; console.log((c ? "PASS " : "FAIL ") + n); };

// "The Keychain key": ONE key shared by every secret file, held here. `rotations` counts how often it is replaced; `removed` how often the Keychain item is removed.
function sharedKey() {
  const k = { key: 0x5a, encrypts: 0, rotations: 0 };
  const safe: SafeStorageLike = {
    async isAsyncEncryptionAvailable() { return true; },
    async encryptStringAsync(p: string) { k.encrypts++; const b = Buffer.from(p, "utf8").map((x) => x ^ k.key); return Buffer.concat([Buffer.from("v10"), b, Buffer.from([b.reduce((a, x) => (a + x) & 255, 0)])]); },
    async decryptStringAsync(e: Buffer) { if (e.length < 4 || e.subarray(0, 3).toString() !== "v10") throw new Error("bad"); const b = e.subarray(3, e.length - 1); if (b.reduce((a, x) => (a + x) & 255, 0) !== e[e.length - 1]) throw new Error("bad"); return { shouldReEncrypt: false, result: Buffer.from(b.map((x) => x ^ k.key)).toString("utf8") }; },
  };
  return { k, safe };
}
const root = mkdtempSync(path.join(os.tmpdir(), "cvapp-upgrade-")); mkdirSync(path.join(root, "tmp"));
try {
  const sdir = path.join(root, "data", "secrets"), { k, safe } = sharedKey();
  const old = new SafeStorageSecretStore(sdir, safe);
  const PLAN = JSON.stringify({ version: 1, issuer: "https://auth.example.test", clientId: "oaiapp_x", subject: "sub", idToken: "ID.T.1", accessToken: "ACCESS-1", refreshToken: "REFRESH-1", scopes: [PLAN_SCOPE, "openid"], expiresAt: new Date(Date.now() + 3600_000).toISOString(), savedAt: new Date().toISOString() });
  // what a v0.0.1 install holds: both legacy API keys, the plan sign-in, the Telegram token
  await old.set("claude-api-key", "sk-ant-LEGACY-KEY-0000000000"); await old.set("openai-api-key", "sk-LEGACY-OPENAI-000000000000"); await old.set(SECRET_NAMES.openaiPlan, PLAN); await old.set(SECRET_NAMES.telegramBotToken, "123456:LEGACY-TELEGRAM-TOKEN");
  const legacyFiles = LEGACY_SECRET_NAMES.map((n) => path.join(sdir, `${n}.bin`));
  ok("setup: the three kinds of secret really are encrypted files on disk (two of them legacy API keys)", legacyFiles.every((f) => existsSync(f)) && readdirSync(sdir).length === 4);
  // an old settings database too (made with the engine's store, NOT with the new app start-up, so nothing has cleaned anything yet)
  { const { openStore } = await import("../../engine/src/store/open.ts"); mkdirSync(path.join(root, "data"), { recursive: true }); const o = await openStore(path.join(root, "data"), { now: new Date() }); if (o.status !== "ok") throw new Error("setup");
    for (const [kk, v] of Object.entries({ "claude.mode": "apiKey", "claude.noticeAcceptedAt": "2026-11-01T10:00:00.000Z", "spend.monthlyCapUsd": 20, "notify.failed": false })) o.db.run("INSERT INTO settings(key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", kk, JSON.stringify(v), new Date().toISOString());
    o.db.close(); }
  ok("immediately before the upgrade: ALL FOUR encrypted files exist (both legacy API keys, the plan sign-in, the Telegram token) and the old settings are in the database", legacyFiles.every((f) => existsSync(f)) && readdirSync(sdir).sort().join() === "claude-api-key.bin,openai-api-key.bin,openai-plan-signin.bin,telegram-bot-token.bin");

  // ---- RESTART with the new version: a fresh store object on the same folder and the same Keychain key ----
  const removedKeychain: string[] = []; const encryptsBefore = k.encrypts;
  const R2 = rig(root); const store2 = new SafeStorageSecretStore(sdir, safe);
  const s1 = await startApp({ ...R2.deps(), secrets: store2, keychainKey: { async remove() { removedKeychain.push("removed"); return null; } } });
  if (s1.status !== "ready") throw new Error("not ready: " + s1.status);
  const c = s1.core;
  ok("after the upgrade starts, the two legacy API-key files are GONE", legacyFiles.every((f) => !existsSync(f)) && readdirSync(sdir).sort().join() === "openai-plan-signin.bin,telegram-bot-token.bin");
  ok("the shared Keychain key was neither removed nor replaced, and nothing else was re-encrypted", removedKeychain.length === 0 && k.key === 0x5a && k.encrypts === encryptsBefore);
  const st = await c.access.state();
  ok("a user who had an API key now sees 'Connect Claude' (nothing chosen yet) with no crash, and the old settings rows are dropped", st.kind === "not_chosen" && c.settings.get().settings["claude.mode"] === null && c.db.all("SELECT key FROM settings WHERE key LIKE 'notify.%' OR key LIKE '%noticeAcceptedAt' OR key LIKE 'spend.%'").length === 0);
  await c.shutdown({ finalBackup: false });

  // ---- a second RESTART: the survivors still decrypt and WORK ----
  const R3 = rig(root); const store3 = new SafeStorageSecretStore(sdir, safe);
  const s2 = await startApp({ ...R3.deps(), secrets: store3 }); if (s2.status !== "ready") throw new Error("not ready 2");
  const c2 = s2.core;
  ok("after a restart the ChatGPT plan sign-in still decrypts (byte for byte) and the Telegram token still decrypts", (await store3.get(SECRET_NAMES.openaiPlan)) === PLAN && (await store3.get(SECRET_NAMES.telegramBotToken)) === "123456:LEGACY-TELEGRAM-TOKEN");
  c2.access.chooseProvider("openai"); c2.access.chooseMode("subscription");
  const st2 = await c2.access.state();
  ok("the ChatGPT plan sign-in WORKS: choosing ChatGPT and the plan shows 'connected' from the saved sign-in", st2.kind === "connected");
  const tg = await c2.telegram.status();
  ok("the Telegram token WORKS: the service finds the saved token (state 'token saved', ready to pair)", tg.state === "token_saved");
  ok("the legacy files are not brought back, and the old key text is nowhere in the data folder or the settings", legacyFiles.every((f) => !existsSync(f)) && !JSON.stringify(c2.settings.get()).includes("LEGACY"));
  await c2.shutdown({ finalBackup: false });
} finally { rmSync(root, { recursive: true, force: true }); }
if (failures) { console.log(`\n${failures} FAILED`); process.exit(1); } else console.log("\nALL PASS");
