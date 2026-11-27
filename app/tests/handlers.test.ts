// Phase 4e: the start-up host and the access handlers, on the REAL core (real files, real engine), fakes only for Claude, the login status, the clock and the Keychain.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { startApp } from "../src/main/core/app-core.ts";
import { createHost } from "../src/main/core/host.ts";
import { createCoreHandlers } from "../src/main/handlers.ts";
import type { AccessView, SignInProgress } from "../src/shared/contract.ts";
import { DB_FILE } from "../../engine/src/store/open.ts";
import { rig, priya } from "./core-rig.ts";
let failures = 0;
const ok = (n: string, c: boolean) => { if (!c) failures++; console.log((c ? "PASS " : "FAIL ") + n); };
const root = mkdtempSync(path.join(os.tmpdir(), "cvapp-handlers-")); mkdirSync(path.join(root, "tmp"));
try {
  const R = rig(root); const ready: string[] = [];
  const host = createHost({ start: () => startApp(R.deps()), onReady: () => ready.push("ready") });
  const pushed: { signin: SignInProgress[]; changed: AccessView[]; copied: string[] } = { signin: [], changed: [], copied: [] };
  const h = createCoreHandlers({ host, now: R.clock, push: { signin: (p) => pushed.signin.push(p), changed: (v) => pushed.changed.push(v) }, copy: (t) => pushed.copied.push(t) });
  const thrown = async (f: () => unknown) => { try { await f(); return false; } catch { return true; } };

  ok("1. before start-up finishes, the status is 'starting' and every access request is refused (nothing runs without a core)", host.status().phase === "starting" && await thrown(() => h["access:get"](undefined)) && await thrown(() => h["access:signIn"](undefined)));
  await host.start();
  ok("2. after start-up the status is 'ready' and the core was handed over once", host.status().phase === "ready" && ready.length === 1);

  let v = await h["access:get"](undefined);
  ok("3. a fresh app: ONE 'Connect Claude' button, not connected, nothing chosen yet, and the one line under it says who decides how plans may be used (no notice, no tick box)", v.kind === "not_chosen" && v.message.tone === "info" && v.message.actions.map((a) => a.label).join() === "Connect Claude" && !v.connected && v.mode === null && v.planLine === "Uses your own Claude plan. Anthropic decides how plans may be used." && !("notice" in v) && !("noticeAccepted" in v));
  const si = await h["access:signIn"](undefined); await new Promise((r) => setTimeout(r, 80));
  ok("4. pressing Connect chooses the plan way by itself and starts the sign-in; here no Claude program exists, so it ends with the plain 'program couldn't start' message, the page is told it is no longer running, and a second press is allowed again", si.started === true && pushed.signin.at(-1)?.running === false && pushed.signin.at(-1)?.message.id === "signin.not_runnable" && (await h["access:signIn"](undefined)).started === true);
  await new Promise((r) => setTimeout(r, 80)); v = await h["access:get"](undefined);
  ok("5. with Claude's own login present (the pretend program reports a Pro plan) the state is now 'connected' with a Test connection button, and the plan is reported", v.kind === "connected" && v.connected && v.mode === "subscription" && /Pro plan/.test(v.message.body) && v.plan === "pro" && v.message.actions.map((a) => a.label).join() === "Test connection");
  const t = await h["access:test"](undefined);
  ok("6. 'Test connection' runs one tiny call and answers in the approved words, with no money in them", t.message?.id === "test.ok" && t.message.tone === "ok" && R.script.calls === 1 && !/\$/.test(t.message.body));
  ok("7. cancelling and pasting a code with nothing running do nothing harmful", (await h["access:cancelSignIn"](undefined)).cancelled === true && (await h["access:submitCode"]({ code: "abc" })).accepted === false);

  // a real sign-in with a pretend Claude program: link, approve, then the connection is tested BY ITSELF
  const prog = path.join(root, "fake-claude.sh"); writeFileSync(prog, '#!/bin/sh\necho "Opening browser to sign in..."\necho "https://claude.ai/oauth/authorize?code=abc "\nexit 0\n', { mode: 0o755 });
  const R5 = rig(path.join(root, "r5")); const host5 = createHost({ start: () => startApp({ ...R5.deps(), claudeBinary: prog }), onReady: () => undefined });
  const p5: SignInProgress[] = []; const h5 = createCoreHandlers({ host: host5, now: R5.clock, push: { signin: (p) => p5.push(p), changed: () => undefined }, copy: () => undefined });
  mkdirSync(path.join(root, "r5", "tmp"), { recursive: true }); await host5.start();
  await h5["access:signIn"](undefined); for (let i = 0; i < 60 && p5.at(-1)?.running !== false; i++) await new Promise((r) => setTimeout(r, 100));
  const ids = p5.map((p) => p.message.id);
  ok("8. after the browser approval the app TESTS the connection by itself (one call) and only then says 'You're signed in': starting, link, waiting, confirming, testing, then the final message", ids.includes("signin.link") && ids.indexOf("signin.testing") > ids.indexOf("signin.confirming") && p5.at(-1)?.message.id === "signin.ok" && p5.at(-1)?.running === false && R5.script.calls === 1);
  ok("9. the connection test went through the usage ledger as a request (counts only, no money)", ((await host5.core()!.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM usage WHERE role = 'test'"))?.n ?? 0) === 1);
  await host5.core()!.shutdown({ finalBackup: false });
  const dis = await h["access:signOut"]({ forget: false }); v = await h["access:get"](undefined);
  ok("10. Disconnect (Claude) only makes the app forget the connection: the screen says 'Connect Claude' again and Claude's own login is not touched (the status program is never asked to sign out)", dis.cleared === true && dis.revoked === false && v.kind === "not_chosen" && v.mode === null);
  const everything = JSON.stringify([v, t, pushed]);
  ok("11. no key, token or path is ever sent back to the page, in any message, detail or event", !everything.includes("sk-ant") && !everything.includes(root));
  ok("12. copying diagnostics goes through the copy function, once", (await h["app:copy"]({ text: "x" })).copied === true && pushed.copied.join() === "x");
  await host.core()!.shutdown(); // a normal quit: writes the last backup

  // start-up problems
  writeFileSync(path.join(root, "data", DB_FILE), "this is not a database".repeat(60));
  const R2 = rig(root, R.secrets); const host2 = createHost({ start: () => startApp(R2.deps()), onReady: () => undefined }); const h2 = createCoreHandlers({ host: host2, push: { signin: () => undefined, changed: () => undefined }, copy: () => undefined });
  await host2.start(); const st = await h2["app:status"](undefined);
  ok("13. a damaged database: the status says so and lists only the usable backups (file, date, reason)", st.phase === "damaged" && st.backups.length >= 1 && st.backups.every((b) => /^b[0-9a-f]{12}$/.test(b.id) && b.createdAt !== null) && !JSON.stringify(st).includes(root) && !JSON.stringify(st).includes("Application Support") && !("file" in st.backups[0]));
  ok("14. while damaged, no access request works (the core does not exist)", await thrown(() => h2["access:get"](undefined)));
  ok("15. restoring a file that was NOT listed is refused (a path from the page is never trusted)", await thrown(() => h2["app:recover"]({ id: "/etc/passwd" })) && host2.status().phase === "damaged");
  ok("16. starting fresh without the confirmation does nothing", (await h2["app:startFresh"]({ confirmed: false })).phase === "damaged");
  const rec = await h2["app:recover"]({ id: st.backups[0].id });
  ok("17. restoring a listed backup brings the app to 'ready' and the core works again", rec.phase === "ready" && (await h2["access:get"](undefined)).kind !== undefined);
  await host2.core()!.shutdown({ finalBackup: false });

  writeFileSync(path.join(root, "data", DB_FILE), "garbage".repeat(100));
  const R3 = rig(root, R.secrets); const host3 = createHost({ start: () => startApp(R3.deps()), onReady: () => undefined }); await host3.start();
  const fr = await host3.startFresh(true);
  ok("18. starting fresh (confirmed) gives an empty, working app", fr.phase === "ready" && host3.core()!.profile.get() === null); await host3.core()!.shutdown({ finalBackup: false });
  const hostBad = createHost({ start: async () => { throw new Error("/Users/someone/secret"); }, onReady: () => undefined, log: () => undefined }); await hostBad.start();
  ok("19. a start-up that throws becomes the plain phase 'failed' (never an exception, never the error text)", hostBad.status().phase === "failed" && JSON.stringify(hostBad.status()) === '{"phase":"failed","backups":[]}');
  void priya;
} finally { rmSync(root, { recursive: true, force: true }); }
if (failures) { console.log(`\n${failures} FAILED`); process.exit(1); } else console.log("\nALL PASS");
