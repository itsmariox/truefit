// Round 9: text is masked in FULL (with the privacy list) before ANY cut on the way to a model, and a privacy list known to be incomplete stops every send.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { startApp } from "../src/main/core/app-core.ts";
import { createHost } from "../src/main/core/host.ts";
import { createProfileHandlers } from "../src/main/profile-handlers.ts";
import { channels, INVALID } from "../src/shared/contract.ts";
import { rig, priya } from "./core-rig.ts";
import { fakeQuery } from "../src/main/core/fake-claude.ts";
let failures = 0;
const ok = (n: string, c: boolean) => { if (!c) failures++; console.log((c ? "PASS " : "FAIL ") + n); };
const root = mkdtempSync(path.join(os.tmpdir(), "cvapp-r9-"));
const LONG = "https://legacy.example.org/" + "a".repeat(1500); // a saved website, longer than the pieces a cut leaves
const filler = (n: number) => { let t = ""; while (t.length < n) t += "Planned and ran marketing work for a retail team, week after week.\n"; return t.slice(0, n); };
// the text, with `at` the index where the saved URL starts: it straddles whatever cut sits inside it
const cvWith = (at: number, total: number) => { const head = "Sam Example\nMarketing Coordinator, Northfield Retail, Leeds, March 2021 - Present\n"; const pre = head + filler(at - head.length - 12); return (pre + "\nPortfolio: " + LONG + "\n" + filler(total)).slice(0, total + LONG.length); };
const mk = (name: string, prep?: (dataDir: string) => void) => { const r = path.join(root, name); mkdirSync(path.join(r, "tmp"), { recursive: true }); prep?.(path.join(r, "data")); return r; };
try {
  const controls: { seen: { role: string; prompt: string }[]; importAnswer?: unknown } = { seen: [] };
  const R = rig(mk("a")); const host = createHost({ start: () => startApp({ ...R.deps(), query: ((a: any) => fakeQuery(priya, controls as never)(a)) as never }), onReady: () => undefined }); await host.start();
  const h = createProfileHandlers({ host, chooseCvFile: async () => path.join(root, "big.txt") }); host.core()!.access.chooseMode("subscription");
  const mine = JSON.parse(JSON.stringify(priya)); mine.identity.website = LONG;
  ok("setup: a profile with a long saved website is saved", (await h["profile:save"]({ profile: mine, baseUpdatedAt: undefined })).ok === true);
  // 1. pasted CV: the saved URL straddles the 60,000-character import cut
  const pasted = cvWith(59_600, 70_000);
  controls.seen.length = 0; await h["profile:import"]({ text: pasted });
  const p1 = controls.seen.map((s) => s.prompt).join("\n");
  ok("1. pasted CV, the saved URL straddles the 60,000 cut: the importer prompt holds no part of it, and still holds the CV", controls.seen.length === 1 && pasted.indexOf(LONG) < 60_000 && pasted.indexOf(LONG) + LONG.length > 60_000 && !/legacy\.example|aaaaaaaa/.test(p1) && /Northfield Retail/.test(p1));
  // 2. picked TXT: the URL straddles 200,000 -> the file is refused with a clear reason, never cut
  const big = cvWith(199_700, 200_400); writeFileSync(path.join(root, "big.txt"), big);
  const pick = await h["profile:importFile"](undefined);
  ok("2. picked TXT over 200,000 characters (saved URL straddling 200,000): refused as too big, nothing cut and handed on", big.indexOf(LONG) < 200_000 && big.indexOf(LONG) + LONG.length > 200_000 && pick.status === "refused" && pick.reason === "too_big");
  writeFileSync(path.join(root, "ok.txt"), cvWith(1_000, 5_000)); const h2 = createProfileHandlers({ host, chooseCvFile: async () => path.join(root, "ok.txt") });
  const pick2 = await h2["profile:importFile"](undefined); ok("2b. a file within the limit is read in full", pick2.status === "picked" && pick2.text.includes(LONG));
  ok("2c. the contract refuses pasted text over 200,000 characters", channels["profile:import"].request({ text: "x".repeat(200_001) }) === INVALID && channels["profile:import"].request({ text: "x".repeat(200_000) }) !== INVALID);
  await host.core()!.shutdown({ finalBackup: false });

  // round 10, item 1: the saved NAME is in the privacy list; the personal site is derived from the ORIGINAL header, so it is still masked and the employer's address is kept
  { const c4 = { seen: [] as { role: string; prompt: string }[] }, R4 = rig(mk("c"));
    const host4 = createHost({ start: () => startApp({ ...R4.deps(), query: ((a: any) => fakeQuery(priya, c4 as never)(a)) as never }), onReady: () => undefined }); await host4.start(); host4.core()!.access.chooseMode("subscription");
    const h4 = createProfileHandlers({ host: host4 }), me = JSON.parse(JSON.stringify(priya)); me.identity.name = "Rhea Exampleperson"; me.identity.website = "";
    ok("round 10 setup: a profile with the name and no website is saved", (await h4["profile:save"]({ profile: me, baseUpdatedAt: undefined })).ok === true);
    const CV4 = "Rhea Exampleperson\nMarketing Coordinator\n\nExperience\nMarketing Coordinator, Northfield Retail, Leeds, March 2021 - Present\n- Grew the newsletter list from 1,200 to 3,600 subscribers in 12 months.\n- Portfolio: https://rhea-exampleperson.dev/work\n- Case study at https://careers.northfield.example/story\nSkills: Google Analytics\n";
    await h4["profile:import"]({ text: CV4 }); const sent4 = c4.seen.map((x) => x.prompt).join("\n");
    ok("round 10 item 1: the personal URL (a host carrying the saved name, in the experience section) is masked, the employer URL is kept, and the name is gone", c4.seen.length === 1 && !/rhea-exampleperson|Rhea|Exampleperson/i.test(sent4) && /careers\.northfield\.example\/story/.test(sent4) && /Northfield Retail/.test(sent4));
    await host4.core()!.shutdown({ finalBackup: false }); }
  // 3. a job snapshot holding a hard fact too long to record: the list is KNOWN incomplete at start-up and nothing is sent
  const R3 = rig(mk("b", (data) => { const jd = path.join(data, "jobs", "2026-01-01-acme"); mkdirSync(jd, { recursive: true }); writeFileSync(path.join(data, ".cvapp-data"), ""); writeFileSync(path.join(jd, "profile-snapshot.json"), JSON.stringify({ identity: { name: "Old Name", website: "https://x.example.org/" + "b".repeat(100_100) } })); }));
  const c3: { seen: { role: string; prompt: string }[] } = { seen: [] };
  const host3 = createHost({ start: () => startApp({ ...R3.deps(), query: ((a: any) => fakeQuery(priya, c3 as never)(a)) as never }), onReady: () => undefined }); await host3.start(); host3.core()!.access.chooseMode("subscription");
  const h3 = createProfileHandlers({ host: host3 }), cv = cvWith(2_000, 3_000);
  const imp = await h3["profile:import"]({ text: cv }); const made = await host3.core()!.jobs.create("We are hiring a marketing lead. " + "More details follow here. ".repeat(10), "text");
  ok("round 10 item 3: the real profile handler shows the privacy-list message (not \"Something went wrong\") and no Resume wording", imp.status === "refused" && imp.message?.body === "Truefit couldn't load its privacy list; nothing was sent. Restart the app." && !/Something went wrong|Resume/.test(JSON.stringify(imp.message)));
  ok("3. a job snapshot with a value over the 100,000 cap: the importer and the ad check make ZERO calls (the model was never reached)", imp.status === "refused" && c3.seen.length === 0 && R3.script.calls === 0 && R3.script.gateCalls === 0 && made !== undefined);
  await host3.core()!.shutdown({ finalBackup: false });
} finally { rmSync(root, { recursive: true, force: true }); }
console.log(failures === 0 ? "\nALL PASS" : `\n${failures} FAILED`); process.exit(failures === 0 ? 0 : 1);
