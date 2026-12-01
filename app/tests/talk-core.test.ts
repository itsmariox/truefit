// Talk on the REAL core, through the REAL attachment entry point (the talk:pick / talk:send handlers with files on disk): three CVs with the same file twice and a contradiction, a fact beyond 60,000
// characters, Cancel while reading, a stale Save, a double Save, the conversation across a restart, Delete everything, and what the model was and was not sent.
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { startApp } from "../src/main/core/app-core.ts";
import { createHost } from "../src/main/core/host.ts";
import { createTalkHandlers } from "../src/main/talk-handlers.ts";
import { rig, priya } from "./core-rig.ts";
import { fakeQuery, type FakeControls } from "../src/main/core/fake-claude.ts";
import { channels, INVALID } from "../src/shared/contract.ts";
let failures = 0; const ok = (n: string, c: boolean) => { if (!c) failures++; console.log((c ? "PASS " : "FAIL ") + n); };
const root = mkdtempSync(path.join(os.tmpdir(), "cvapp-talkcore-")); mkdirSync(path.join(root, "tmp")); mkdirSync(path.join(root, "files"));
const file = (n: string, t: string) => { const f = path.join(root, "files", n); writeFileSync(f, t); return f; };
const head = (name: string) => `${name}\n${name.split(" ")[0].toLowerCase()}@example.test | +44 7700 900111\nWebsite: ${name.toLowerCase().replace(/ /g, "-")}.dev\n\nExperience\n`;
const cvA = head("Jane Exampleperson") + "Senior Engineer at Zeta Corp 2019 - 2022\n- Built the billing system for 40000 customers\n- Cut invoice errors by half\nEngineer at Yarrow Ltd 2016 - 2019\n- Wrote the first mobile app\nSkills: Go, SQL\n";
const cvC = head("Jane Exampleperson") + "Lead Engineer at Zeta Corp 2019 - 2023\n- Built the billing system for 40000 customers\n- Ran the platform team of six\nPrincipal at Xenon 2023 - Present\n- Designed the event pipeline\nSkills: Go\n";
const filler = (n: number) => Array.from({ length: n }, (_v, i) => `Volunteered at community event ${i} in the neighbourhood`).join("\n");
const cvLong = head("Jane Exampleperson") + "Engineer at Early 2010 - 2012\n- Did early things\n" + filler(1700) + "\nPrincipal at Omega 2023 - Present\n- Shipped the beyond-the-limit achievement\nSkills: Zig\n";

try {
  const R = rig(root); const controls: Partial<FakeControls> = { seen: [] }; let hold: Promise<void> | null = null, calls = 0;
  const base = fakeQuery(priya, controls); const query = (a: { prompt?: string; options: any }) => { calls++; const it = base(a as never); return (async function* () { if (hold) await hold; yield* it; })(); };
  const mk = () => createHost({ start: () => startApp({ ...R.deps(), query: query as never }), onReady: () => undefined });
  let host = mk(); await host.start(); let core = host.core()!;
  core.settings.set({ "claude.mode": "subscription" } as never); core.profile.save(JSON.parse(JSON.stringify(priya)));
  let picked: string[] = []; let { handlers: h } = createTalkHandlers({ host, chooseCvFiles: async () => picked });
  const files = async (...f: string[]) => { picked = f; const r = await h["talk:pick"](undefined); return r.files.map((x) => x.token); };
  const view = () => h["talk:get"](undefined);
  const stored = () => JSON.stringify(core.profile.get()), skill = (n: string) => core.profile.get()!.skills.some((s) => s.name === n);
  const prof0 = stored();

  // ---- the entry point itself ----
  const pick0 = await (async () => { picked = [path.join(root, "files", "x.exe"), "relative/cv.txt"]; return h["talk:pick"](undefined); })();
  ok("a file the dialog or a drop names must be an allowed kind and an absolute path; nothing else gets a token", pick0.files.length === 0 && pick0.refused.length === 1);
  const unknown = await h["talk:send"]({ text: "", tokens: ["not-a-token"] });
  ok("a token that was never handed out is refused, and nothing is sent", unknown.status === "refused" && unknown.reason === "file" && calls === 0);
  ok("the contract has no way to name a path: talk:send takes tokens only", channels["talk:send"].request({ text: "", tokens: [], path: "/etc/passwd" }) === INVALID && channels["talk:send"].request({ text: "", tokens: [] }) !== INVALID);

  // ---- three CVs: the same file twice and a contradiction ----
  const t1 = await files(file("a.txt", cvA), file("a-copy.txt", cvA), file("c.txt", cvC)); ok("three files get three tokens", t1.length === 3);
  const sent = await h["talk:send"]({ text: "", tokens: t1 }); if (sent.status !== "ok") throw new Error(JSON.stringify(sent));
  let m = sent.view.messages.at(-1)!, p = m.proposal!;
  ok("the proposal is a card: three jobs and their achievements are listed with their file, the same file twice is read once, and the profile is NOT changed", !!p && p.status === "pending" && p.changes.filter((c) => c.what === "Job").length === 3 && p.notes.some((n) => /a-copy\.txt: this is the same file as a\.txt/.test(n)) && stored() === prof0);
  ok("the two CVs that disagree about Zeta Corp are flagged for a look, not merged in silence", p.notes.some((n) => /^To look at after saving: .*Zeta Corp/.test(n)));
  ok("the conversation shows the attached files by NAME", sent.view.messages.some((x) => x.role === "user" && x.files.includes("a.txt") && x.files.includes("c.txt")));
  ok("contact details and the personal website never reached the model (nor the first-import caveat's unrecognised sites)", controls.seen!.filter((x) => x.role === "importer").every((x) => !/example\.test|7700|jane-exampleperson\.dev/i.test(x.prompt)) && controls.seen!.some((x) => x.role === "importer"));
  const rev1 = await h["talk:save"]({ id: p.id }), rev2 = await h["talk:save"]({ id: p.id });
  ok("double Save: applied once; the second says it was already saved", rev1.status === "saved" && !rev1.already && rev2.status === "saved" && rev2.already === true && core.profile.get()!.roles.filter((r) => r.company === "Zeta Corp").length === 1);
  const after = core.profile.get()!; ok("Save: the three jobs are in the profile (the profile page and the pipeline read it from the store); hard facts are as they were; no CV text is kept", after.roles.length === priya.roles.length + 3 && after.identity.email === priya.identity.email && !JSON.stringify(core.profile.overview()).includes("Volunteered"));
  ok("a card for the disagreement now shows on My profile", core.profile.overview().cards.some((c) => c.kind === "contradiction" && /Zeta Corp/.test(c.message)));

  // ---- a fact beyond 60,000 characters ----
  const tl = await files(file("long.txt", cvLong)); const lg = await h["talk:send"]({ text: "", tokens: tl }); if (lg.status !== "ok") throw new Error("long");
  const lp = lg.view.messages.at(-1)!.proposal!; ok("a role and achievement beyond the first 60,000 characters are found, with the part of the file they came from", cvLong.indexOf("Omega") > 70_000 && lp.changes.some((c) => /Omega/.test(c.after ?? "") && /part \d+ of \d+/.test(c.from ?? "")) && lp.changes.some((c) => c.after === "Zig"));
  await h["talk:save"]({ id: lp.id }); ok("saved, the late job is trusted (found word for word in the whole text)", core.profile.get()!.roles.some((r) => r.company === "Omega" && r.bullets[0].status === "verified"));

  // ---- Cancel while reading ----
  const before = stored(), nProps = (await view()).messages.filter((x) => x.proposal).length; let release: () => void = () => undefined; hold = new Promise<void>((r) => { release = r; });
  const tc = await files(file("a2.txt", cvA.replace(/Zeta Corp/g, "Zeta Two"))); const running = h["talk:send"]({ text: "", tokens: tc }); await new Promise((r) => setTimeout(r, 200));
  ok("while it reads, a second message is refused as busy and Cancel is accepted", (await h["talk:cancel"](undefined)).cancelled === true && (await h["talk:send"]({ text: "hello", tokens: [] })).status === "refused");
  release(); hold = null; const cres = await running;
  ok("Cancel: nothing is written and no suggestion is made", cres.status === "refused" && cres.reason === "cancelled" && stored() === before && (await view()).messages.filter((x) => x.proposal).length === nProps);

  // ---- the Interviewer, a stale Save ----
  const said = await h["talk:send"]({ text: `I also use Kubernetes daily; write me on ${"jane.other@example.net"} or ${priya.identity.email}`, tokens: [] }); if (said.status !== "ok") throw new Error("said");
  const sp = said.view.messages.at(-1)!.proposal!; ok("the Interviewer proposes a skill as a card; nothing is saved", sp.status === "pending" && sp.changes[0].after === "Kubernetes" && !skill("Kubernetes"));
  ok("no email address (the person's, or a stranger's) was sent to the model", controls.seen!.filter((x) => x.role === "interviewer").every((x) => !x.prompt.includes(priya.identity.email!) && !x.prompt.includes("jane.other@example.net")) && controls.seen!.some((x) => x.role === "interviewer" && /\[email\]/.test(x.prompt)));
  const edited = JSON.parse(JSON.stringify(core.profile.get())); edited.skills.push({ name: "Terraform", status: "verified" }); core.profile.save(edited); // a form edit after the suggestion
  const stale = await h["talk:save"]({ id: sp.id });
  ok("stale: Save is refused with the clear message and nothing from the suggestion is written; the form edit stays", stale.status === "refused" && stale.reason === "stale" && /changed after this was suggested/.test(stale.message) && !skill("Kubernetes") && skill("Terraform"));
  const fresh = await h["talk:send"]({ text: "I also use Kubernetes daily", tokens: [] }); if (fresh.status !== "ok") throw new Error("fresh"); const fp = fresh.view.messages.at(-1)!.proposal!;
  ok("Not this: the suggestion is emptied and the conversation stays", (await h["talk:discard"]({ id: fp.id })).discarded && (await view()).messages.find((x) => x.proposal?.id === fp.id)!.proposal!.status === "discarded" && !skill("Kubernetes"));

  // ---- the conversation across a restart, and a pending suggestion that still works ----
  const again = await h["talk:send"]({ text: "I also use Kubernetes daily", tokens: [] }); if (again.status !== "ok") throw new Error("again"); const rp = again.view.messages.at(-1)!.proposal!; const nMsgs = again.view.messages.length;
  await core.shutdown(); host = mk(); await host.start(); core = host.core()!; ({ handlers: h } = createTalkHandlers({ host, chooseCvFiles: async () => picked }));
  const back = await view(); ok("restart: the whole conversation is shown again, with its waiting suggestion", back.messages.length === nMsgs && back.messages.at(-1)!.proposal!.id === rp.id && back.messages.at(-1)!.proposal!.status === "pending");
  const sv = await h["talk:save"]({ id: rp.id }), sv2 = await h["talk:save"]({ id: rp.id });
  ok("restart: Save after the restart applies once (Kubernetes is in, trusted as said, and the live profile has it)", sv.status === "saved" && sv2.status === "saved" && sv2.already === true && skill("Kubernetes") && JSON.parse(JSON.stringify(core.profile.get()!.skills.find((s) => s.name === "Kubernetes"))).status === "verified");

  // ---- Stop while the selected file is still being read on this Mac ----
  { const t = await files(file("stop-me.txt", cvA.replace(/Zeta Corp/g, "Zeta Three"))), c0 = calls, before2 = stored(), pending = h["talk:send"]({ text: "", tokens: t });
    const stopped = await h["talk:cancel"](undefined); const res = await pending;
    ok("Stop during the local file read is accepted (it returned false before), and then no provider call is made and no suggestion is created", stopped.cancelled === true && res.status === "refused" && res.reason === "cancelled" && calls === c0 && stored() === before2 && !(await view()).messages.some((x) => /Zeta Three/.test(JSON.stringify(x.proposal))));
    ok("a Stop with nothing running says nothing was running", (await h["talk:cancel"](undefined)).cancelled === false); }

  // ---- partial reads: a readable file and a stale token ----
  { const t = await files(file("ok.txt", cvA.replace(/Zeta Corp/g, "Zeta Four"))), res = await h["talk:send"]({ text: "", tokens: [...t, "stale-token"] }); if (res.status !== "ok") throw new Error("partial");
    const p = res.view.messages.at(-1)!.proposal!; ok("the readable file is used and the stale one is NAMED as not read, in the card", p.changes.length > 0 && p.notes.some((n) => /no longer available/.test(n)));
    await h["talk:discard"]({ id: p.id });
    ok("Not this removes the notes and file names from talk:get too", (await view()).messages.every((x) => !x.proposal || x.proposal.id !== p.id || (x.proposal.notes.length === 0 && x.proposal.files.length === 0 && x.proposal.changes.length === 0))); }

  // ---- a valid long CV of many short parts: every part is read ----
  { const many = head("Jane Exampleperson") + Array.from({ length: 30 }, (_v, i) => `Engineer at Employer${i} 2020 - 2021\n${"community reporting operations ".repeat(198)}\n`).join("") + "\nSkills: finalboundarycanary";
    const c0 = controls.seen!.length, t = await files(file("many.txt", many)), res = await h["talk:send"]({ text: "", tokens: t }); if (res.status !== "ok") throw new Error("many");
    const p = res.view.messages.at(-1)!.proposal!, used = controls.seen!.slice(c0).filter((x) => x.role === "importer");
    ok("185,000+ characters in many short parts: every part is read and the last skill is in the card, with no 'not read' warning", many.length > 185_000 && used.length > 24 && p.changes.some((c) => c.after === "finalboundarycanary") && !p.notes.some((n) => /not read/.test(n)));
    await h["talk:discard"]({ id: p.id }); }

  // ---- files AND typed words in one send: both are handled, as two cards, in order ----
  { controls.interviewAnswer = { reply: "Got it.", ops: [{ op: "addSkill", name: "Ansible", tags: [] }] }; const c0 = controls.seen!.length, t = await files(file("both.txt", cvC.replace(/Zeta Corp/g, "Zeta Five").replace(/Xenon/g, "Xenon Five"))), res = await h["talk:send"]({ text: "I also use Ansible daily", tokens: t }); delete controls.interviewAnswer; if (res.status !== "ok") throw new Error("mixed");
    const cards = res.view.messages.filter((x) => x.proposal && x.proposal.status === "pending").map((x) => x.proposal!), last = res.view.messages.filter((x) => x.role === "user").at(-1)!;
    ok("the typed words are NOT dropped: one card for the files and one from the Interviewer, in the same send", cards.length === 2 && cards[0].files.includes("both.txt") && cards[1].changes[0].after === "Ansible" && last.text === "I also use Ansible daily" && controls.seen!.slice(c0).some((x) => x.role === "interviewer"));
    ok("the second card says to save the first one first", cards[1].notes.some((n) => /files first/.test(n)));
    const second = await h["talk:save"]({ id: cards[1].id }); ok("saving the second first is refused (it was made for the profile after the files)", second.status === "refused" && second.reason === "stale");
    const again = await h["talk:send"]({ text: "", tokens: await files(file("both2.txt", cvC.replace(/Zeta Corp/g, "Zeta Six").replace(/Xenon/g, "Xenon Six"))) }); void again;
    // a fresh pair, saved in order
    controls.interviewAnswer = { reply: "ok", ops: [{ op: "addSkill", name: "Pulumi", tags: [] }] }; const t2 = await files(file("both3.txt", cvC.replace(/Zeta Corp/g, "Zeta Seven").replace(/Xenon/g, "Xenon Seven"))), pair = await h["talk:send"]({ text: "I also use Pulumi weekly", tokens: t2 }); if (pair.status !== "ok") throw new Error("pair");
    delete controls.interviewAnswer; const [f1, f2] = pair.view.messages.filter((x) => x.proposal && x.proposal.status === "pending").map((x) => x.proposal!).slice(-2);
    const s1 = await h["talk:save"]({ id: f1.id }), s2 = await h["talk:save"]({ id: f2.id });
    ok("saved in order, both are applied (the second was bound to the profile AFTER the first)", s1.status === "saved" && s2.status === "saved" && core.profile.get()!.roles.some((r) => r.company === "Zeta Seven")); }

  // ---- every Interviewer block is masked: a stored role holding someone's email, a review item, the scrollback, and a long saved website in a reply ----
  { const p = JSON.parse(JSON.stringify(core.profile.get())), SITE = "https://talk-long.example.invalid/" + "q".repeat(250) + "/finalcanary", EM = "role-contact@example.invalid";
    p.roles[0].company = `Employer (${EM})`; p.identity.website = SITE; ok("(the profile with a stored contact in a role and a long saved website)", core.profile.save(p).ok);
    controls.interviewAnswer = { reply: "X".repeat(1150) + " " + SITE, ops: [] }; const n = controls.seen!.length;
    const first = await h["talk:send"]({ text: "Repeat the sample.", tokens: [] }); delete controls.interviewAnswer; const second = await h["talk:send"]({ text: "Please continue.", tokens: [] });
    const prompts = controls.seen!.slice(n).filter((x) => x.role === "interviewer").map((x) => x.prompt), blocks = (t: string) => ["facts", "review_items", "conversation", "message"].map((b) => t.match(new RegExp(`<${b}>([\\s\\S]*?)</${b}>`))?.[1] ?? "");
    ok("no block of any Interviewer call holds the stranger's email from a stored role", first.status === "ok" && second.status === "ok" && prompts.length === 2 && prompts.every((x) => !x.includes(EM)) && prompts.every((x) => blocks(x).every((b) => !b.includes(EM))));
    ok("a long saved website that crossed the 1,200-character reply cap is masked BEFORE the cut: not even its start comes back from the scrollback", prompts.every((x) => !x.includes("https://talk-long.example.invalid/qq") && !x.includes("finalcanary")) && first.view.messages.at(-1)!.text.length <= 1200 && !first.view.messages.at(-1)!.text.includes("talk-long.example.invalid")); }

  // ---- a long typed message: masked whole, THEN cut; the person is told ----
  { const em = priya.identity.email!, local = em.split("@")[0], long = "word ".repeat(1598) + em.slice(0, 5) + em.slice(5) + " end " + "tail ".repeat(100); // the address starts a few characters before character 8,000
    const at = long.indexOf(em), n = controls.seen!.length; ok("(the typed address straddles the 8,000-character cut)", at < 8000 && at + em.length > 8000);
    const r = await h["talk:send"]({ text: long, tokens: [] }); const prompts = controls.seen!.slice(n).filter((x) => x.role === "interviewer").map((x) => x.prompt);
    ok("a saved email straddling the cut reaches the model in no part", r.status === "ok" && prompts.length === 1 && !prompts[0].includes(local) && !prompts[0].includes(em.slice(0, 5)));
    ok("the person is told the message was long", r.status === "ok" && r.view.messages.some((x) => x.role === "assistant" && /Your message was long, so I read the first 8,000 characters/.test(x.text)));
    const n2 = controls.seen!.length, r2 = await h["talk:send"]({ text: "short one", tokens: [] }); ok("a short message carries no such notice", r2.status === "ok" && controls.seen!.length > n2 && r2.view.messages.filter((x) => /Your message was long/.test(x.text)).length === 1); }

  // ---- Delete everything ----
  const dataDir = path.join(root, "data"); const res = await core.deleteEverything(true);
  const left: string[] = []; const walk = (d: string) => { for (const n of readdirSync(d)) { const f = path.join(d, n); if (statSync(f).isDirectory()) walk(f); else if (/Kubernetes|Zeta/.test(readFileSync(f, "latin1"))) left.push(f); } }; try { walk(dataDir); } catch { /* the folder is gone */ }
  ok("Delete everything removes the conversations: no database, and nothing in the data folder holds them", (res as { ok: boolean }).ok === true && left.length === 0);
} catch (e) { failures++; console.log("FAIL (threw) " + (e as Error).stack); } finally { rmSync(root, { recursive: true, force: true }); }
console.log(failures === 0 ? "\nall talk-core tests passed" : `\n${failures} talk-core test(s) FAILED`); process.exit(failures === 0 ? 0 : 1);
