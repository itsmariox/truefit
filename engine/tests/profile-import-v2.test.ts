// Schema v2, step B: the CV import as code. Contacts and the proposed name come from the raw text; trust comes from a word-for-word match against the masked CV text; a second import of
// the same CV upgrades items instead of duplicating them; a second, different CV merges into the same roles and records what each source said.
import { emptyProfile2, migrateV1ToV2, validateProfile2, type Profile2 } from "../src/profile-v2.ts";
import { extractContacts, mergeImportV2, proposeName } from "../src/profile-import-v2.ts";
import type { Profile } from "../src/profile.ts";
let failures = 0; const ok = (n: string, c: boolean) => { if (!c) failures++; console.log((c ? "PASS " : "FAIL ") + n); };
const T0 = "2026-03-01T10:00:00.000Z", T1 = "2026-03-02T10:00:00.000Z";
const CV = `Sam Example
sam.example@example.org | 07700 900456 | linkedin.com/in/sam-example | github.com/samexample

Profile
Marketing lead with eight years of retail experience.

Experience
Marketing Executive, Acme Retail, Leeds, 2019 - present
- Grew the monthly newsletter list from 1,200 to 3,600 subscribers in 12 months
- Reported weekly on campaign results in Google Analytics
Marketing Assistant, Brightwell Home, Leeds, 2016 - 2019
- Ran social posting for a small retail brand

Skills: Email marketing, Google Analytics, Social media

Education
BA Business Management, Example University, 2015`;
const ANSWER = { roles: [
  { title: "Marketing Executive", company: "Acme Retail", location: "Leeds", start_year: 2019, start_month: 1, current: true, bullets: [{ text: "Grew the monthly newsletter list from 1,200 to 3,600 subscribers in 12 months", tags: ["email"] }, { text: "Reported on campaign results every week with Google Analytics", tags: [] }] },
  { title: "Marketing Assistant", company: "Brightwell Home", location: "Leeds", start_year: 2016, start_month: 1, end_year: 2019, end_month: 1, bullets: [{ text: "Ran social posting for a small retail brand", tags: [] }] }],
  skills: ["Email marketing", "Google Analytics", "Python"], education: ["BA Business Management, Example University, 2015"] };

{ // contacts and name
  const c = extractContacts(CV);
  ok("contacts: email, phone, LinkedIn and a profile link are read from the raw text by code", c.email === "sam.example@example.org" && c.phone === "07700 900456" && /linkedin\.com\/in\/sam-example/.test(c.linkedin ?? "") && c.links.some((l) => /github\.com\/samexample/.test(l)));
  ok("name: the top line is proposed; headings, lines with digits or an email are not", proposeName(CV) === "Sam Example" && proposeName("Curriculum Vitae\n12 Example Road\nJamie de Vries\nmarketing") === "Jamie de Vries" && proposeName("CV\nmarketing manager\nsam@example.org") === null);
}
// a fresh import into an empty profile
const r1 = mergeImportV2(emptyProfile2(T0), ANSWER, CV, { label: "CV one", now: T0 }), p1 = r1.profile;
{
  const acme = p1.facts.roles.find((r) => r.company === "Acme Retail")!;
  ok("fresh import: an exact bullet is trusted (origin cv, with its source); a reworded one is kept but stays under review and is counted", acme.bullets[0].meta.trust === "trusted" && acme.bullets[0].meta.origin === "cv" && acme.bullets[0].meta.sourceId === r1.sourceId && acme.bullets[1].meta.trust === "review" && r1.notFromCv === 1);
  ok("fresh import: a skill not in the CV (Python) is dropped, the two that are in it are trusted; the education line is trusted", p1.facts.skills.map((s) => s.name).join() === "Email marketing,Google Analytics" && p1.facts.skills.every((s) => s.meta.trust === "trusted") && p1.facts.education[0].meta.trust === "trusted" && r1.dropped === 1);
  ok("fresh import: roles whose title and company are in the CV are trusted; dates come from the answer", acme.meta.trust === "trusted" && acme.end === "present" && acme.claims?.length === 1);
  ok("fresh import: contacts and the proposed name fill the LOCKED block (by code, from the raw text) and the name is reported for confirmation", p1.locked.contact.email === "sam.example@example.org" && p1.locked.contact.phone === "07700 900456" && p1.locked.identity.name === "Sam Example" && r1.proposedName === "Sam Example");
  const src = p1.sources[0];
  ok("fresh import: the source keeps the MASKED CV text (no email, phone or LinkedIn in it) and a fingerprint, and the change is logged", src.text!.length > 50 && !/example\.org|07700|linkedin\.com/.test(src.text!) && src.textHash.length === 64 && p1.log.at(-1)!.actor === "import" && validateProfile2(p1).length === 0);
}
// the owner's migration path: a v1 profile full of drafts, then the SAME CV once
{
  const v1: Profile = { schemaVersion: 3, identity: { name: "Sam Example", city: "Leeds", country: "UK", email: "keep@example.org" }, roles: [
    { id: "r1", title: "Marketing Executive", company: "Acme Retail", location: "Leeds", start: { y: 2019, m: 1 }, end: "present", status: "draft", bullets: [
      { id: "b1", text: "Grew the monthly newsletter list from 1,200 to 3,600 subscribers in 12 months", tags: ["email"], status: "draft" },
      { id: "b2", text: "Something the CV does not say", tags: [], status: "draft" }] }],
    skills: [{ name: "Email marketing", status: "draft" }, { name: "Not in the CV", status: "draft" }], education: [{ id: "e1", text: "BA Business Management, Example University, 2015", status: "draft" }], focusTypes: [], doNotUse: [],
    rules: { salaryFloor: null, location: { current: "", targets: [], workModes: [], cvLocationLines: [] }, seniority: { levels: [] }, workAuthorisedCountries: [], sponsorshipEverywhere: false } };
  const legacy = migrateV1ToV2(v1, T0), r = mergeImportV2(legacy, ANSWER, CV, { label: "same CV", now: T1 }), acme = r.profile.facts.roles.find((x) => x.company === "Acme Retail")!;
  ok("re-import: the draft bullet the CV really contains is UPGRADED to trusted (no copy added); the one the CV does not contain stays under review", acme.bullets.filter((b) => /Grew the monthly/.test(b.text)).length === 1 && acme.bullets.find((b) => b.id === "b1")!.meta.trust === "trusted" && acme.bullets.find((b) => b.id === "b1")!.meta.origin === "cv" && acme.bullets.find((b) => b.id === "b2")!.meta.trust === "review");
  ok("re-import: the Acme role, the skill and the education line were matched (upgraded), nothing was duplicated; only the second role and the new bullets were added", r.profile.facts.roles.filter((x) => x.company === "Acme Retail").length === 1 && r.profile.facts.skills.filter((s) => s.name === "Email marketing").length === 1 && r.profile.facts.education.length === 1 && r.upgraded >= 4 && r.added.roles === 1);
  ok("re-import: the unmatched legacy skill stays under review (never silently trusted), and the user's own email in the locked block is NOT overwritten", r.profile.facts.skills.find((s) => s.name === "Not in the CV")!.meta.trust === "review" && r.profile.locked.contact.email === "keep@example.org" && r.proposedName === null);
}
// idempotent, and a different second CV
{
  const again = mergeImportV2(p1, ANSWER, CV, { label: "CV one again", now: T1 });
  ok("same CV twice: nothing is added, the source is not duplicated, trust does not change", again.duplicateSource && again.profile.sources.length === 1 && again.added.bullets === 0 && again.added.roles === 0 && JSON.stringify(again.profile.facts) === JSON.stringify(p1.facts));
  const CV2 = CV.replace("2019 - present", "2020 - present").replace("sam.example@example.org", "other@example.org") + "\nA new line";
  const ANS2 = JSON.parse(JSON.stringify(ANSWER)); ANS2.roles[0].start_year = 2020; ANS2.roles[0].bullets.push({ text: "A new line" });
  const m = mergeImportV2(p1, ANS2, CV2, { label: "CV two", now: T1 }), acme = m.profile.facts.roles.filter((x) => x.company === "Acme Retail");
  ok("two different CVs: they merge into ONE Acme role, both sources are listed, the role records what EACH source said about its start, and the first CV's contact details stay", acme.length === 1 && m.profile.sources.length === 2 && acme[0].claims!.length === 2 && acme[0].claims!.map((c) => c.start!.y).sort().join() === "2019,2020" && m.profile.locked.contact.email === "sam.example@example.org" && acme[0].bullets.some((b) => b.text === "A new line"));
}
// a bullet carrying a contact detail is dropped
{
  const bad = { roles: [{ title: "Marketing Executive", company: "Acme Retail", bullets: [{ text: "Call 020 7946 0958 for details" }, { text: "Ran social posting for a small retail brand" }] }] };
  const r = mergeImportV2(emptyProfile2(T0), bad, CV, { label: "x", now: T0 });
  ok("a bullet that holds a phone number is dropped, the clean one is kept", r.profile.facts.roles[0].bullets.length === 1 && r.dropped === 1);
}
{ // whole words only: trust must not come from a fragment of another word
  const cv = "Sam Example\nMarketing Assistant, Acmeville Stores, Leeds, 2019 - present\n- Did good work for the shop team every week\nSkills: Good communication";
  const ans = { roles: [{ title: "Marketing Assistant", company: "Acme", start_year: 2019, current: true, bullets: [{ text: "Did good work" }] }], skills: ["Go", "R", "Good communication"], education: [] };
  const r = mergeImportV2(emptyProfile2(T0), ans, cv, { label: "x", now: T0 }), role = r.profile.facts.roles[0];
  ok("whole words: a skill 'Go' or 'R' is NOT found in a CV that only says 'good'; the company 'Acme' is NOT found in 'Acmeville' (the role stays under review); a real whole-word skill is trusted", r.profile.facts.skills.map((s) => s.name).join() === "Good communication" && role.meta.trust === "review" && r.profile.facts.skills[0].meta.trust === "trusted");
  ok("whole words: a bullet that is only a fragment ('Did good work' inside a longer sentence) is NOT a word-for-word match of a different sentence, but the same words as a phrase are found (phrases inside longer text count)", role.bullets[0].meta.trust === "trusted");
}
{ // decision B: an earlier item whose words ARE in the CV is upgraded even when Claude's answer skips it
  const v1: Profile = { schemaVersion: 3, identity: { name: "Sam Example", city: "Leeds", country: "UK" }, roles: [{ id: "r1", title: "Marketing Executive", company: "Acme Retail", location: "", start: { y: 2019, m: 1 }, end: "present", status: "draft", bullets: [
    { id: "b1", text: "Reported weekly on campaign results in Google Analytics", tags: [], status: "draft" }, { id: "b2", text: "Invented achievement that is nowhere in the CV", tags: [], status: "draft" }] }],
    skills: [{ name: "Social media", status: "draft" }, { name: "Quantum physics", status: "draft" }], education: [{ id: "e1", text: "BA Business Management, Example University, 2015", status: "draft" }], focusTypes: [], doNotUse: [],
    rules: { salaryFloor: null, location: { current: "", targets: [], workModes: [], cvLocationLines: [] }, seniority: { levels: [] }, workAuthorisedCountries: [], sponsorshipEverywhere: false } };
  const r = mergeImportV2(migrateV1ToV2(v1, T0), { roles: [], skills: [], education: [] }, CV, { label: "same CV, empty answer", now: T1 }), role = r.profile.facts.roles[0];
  ok("re-match: with an EMPTY answer from Claude, earlier items whose words are in the CV (the bullet, the role, 'Social media', the education line) become trusted from the CV; items not in the CV stay under review", role.bullets[0].meta.trust === "trusted" && role.bullets[0].meta.origin === "cv" && role.bullets[1].meta.trust === "review" && role.meta.trust === "trusted" && r.profile.facts.skills[0].meta.trust === "trusted" && r.profile.facts.skills[1].meta.trust === "review" && r.profile.facts.education[0].meta.trust === "trusted" && r.upgraded === 4);
}
void (null as unknown as Profile2);
{ // the employer achievement survives the whole import; a bullet that carries a redaction placeholder is never trusted and never printed
  const { toV1View } = await import("../src/profile-v2.ts"), { profileToPersona } = await import("../src/profile.ts"), { renderCvHtml } = await import("../src/cv/html.ts"), { loadFonts } = await import("../src/cv/render.ts"), { reviewCards } = await import("../src/profile-review.ts"), { maskForImport } = await import("../src/profile-import.ts");
  const raw = ["Sam Example", "Marketing Lead", "", "Experience", "Marketing Executive, Acme Retail, Leeds, 2019 - present", "Website: launched employer.example.com to support a \u00a31M campaign.", "- Ran the newsletter for 3,600 subscribers", "- See my portfolio at https://portfolio.example.test/ for samples"].join("\n");
  const masked = maskForImport(raw);
  const answer = { roles: [{ title: "Marketing Executive", company: "Acme Retail", location: "Leeds", start_year: 2019, start_month: 1, end_year: null, end_month: null, current: true, bullets: [{ text: "Website: launched employer.example.com to support a \u00a31M campaign.", tags: [] }, { text: "Ran the newsletter for 3,600 subscribers", tags: [] }, { text: "See my portfolio at [link] for samples", tags: [] }] }], skills: [], education: [] };
  const r = mergeImportV2(emptyProfile2(T0), answer, raw, { label: "CV", now: T0 }), role = r.profile.facts.roles[0], by = (t: string) => role.bullets.find((b) => b.text.includes(t))!;
  ok("import: the employer achievement keeps its address in the masked text and is trusted", masked.includes("launched employer.example.com") && by("employer.example.com").meta.trust === "trusted");
  ok("import: a bullet that holds a redaction placeholder (a copied personal link) is NOT trusted, even though it matches the masked CV", by("[link]").meta.trust === "review" && by("Ran the newsletter").meta.trust === "trusted");
  const cards = reviewCards(r.profile, new Date(T0)).filter((c) => c.key.startsWith("hidden-link:"));
  ok("import: it gets a plain review card (edit or dismiss, no accept)", cards.length === 1 && /contains placeholder text/.test(cards[0].message) && cards[0].options.join() === "edit,dismiss" && !reviewCards(r.profile, new Date(T0)).some((c) => c.key.startsWith("needs-review:") && c.factIds.includes(by("[link]").id)));
  const view = toV1View(r.profile), persona = profileToPersona(view, new Date(T0)), roleId = view.roles[0].id, fonts = await loadFonts();
  const html = renderCvHtml(view, { focus_id: null, summary: "A summary.", achievements: [], roles: [{ role: roleId, bullets: persona.bullets.map((b) => b.id) }], skills: [], questions: [], notes: "" } as never, { fonts });
  const page = html.slice(html.indexOf("<body>"));
  ok("import: the CV carries the employer achievement with its address, and nothing of the cut personal line", page.includes("employer.example.com") && !page.includes("[link]") && !page.includes("See my portfolio") && persona.bullets.length === 2);
}
{ // the placeholder rule holds on EVERY path: page save, card action, role import. Each asserts the stored trust and the rendered CV
  const { toV1View } = await import("../src/profile-v2.ts"), { profileToPersona } = await import("../src/profile.ts"), { renderCvHtml } = await import("../src/cv/html.ts"), { loadFonts } = await import("../src/cv/render.ts");
  const { applyCardAction, reviewCards } = await import("../src/profile-review.ts"), { openDb } = await import("../src/store/db.ts"), { migrate } = await import("../src/store/migrate.ts"), { MIGRATIONS } = await import("../src/store/schema.ts"), PS = await import("../src/store/profile-store.ts");
  const fonts = await loadFonts(), NOW = new Date(T0);
  const page = (p: Profile2) => { const v = toV1View(p), ids = profileToPersona(v, NOW).bullets.map((b) => b.id), h = renderCvHtml(v, { focus_id: null, summary: "A summary.", achievements: [], roles: v.roles.filter((r) => r.status === "verified").map((r) => ({ role: r.id, bullets: ids.filter((id) => r.bullets.some((b) => b.id === id)) })), skills: [], questions: [], notes: "" } as never, { fonts }); return h.slice(h.indexOf("<body>")); };
  const raw = ["Sam Example", "", "Experience", "Marketing Executive, Acme Retail, Leeds, 2019 - present", "- Ran the newsletter for 3,600 subscribers", "- See my portfolio at https://portfolio.example.test/ for samples"].join("\n");
  const answer = { roles: [{ title: "Marketing Executive", company: "Acme Retail", location: "Leeds", start_year: 2019, start_month: 1, end_year: null, end_month: null, current: true, bullets: [{ text: "Ran the newsletter for 3,600 subscribers", tags: [] }, { text: "See my portfolio at [link] for samples", tags: [] }] }], skills: [], education: [] };
  const db = openDb(":memory:"); migrate(db, MIGRATIONS);
  ok("rule: the import itself stores the placeholder bullet under review", PS.saveProfileV2(db, mergeImportV2(emptyProfile2(T0), answer, raw, { label: "CV", now: T0 }).profile, new Date(T0)).ok);
  const stored = () => (PS.loadProfileV2(db) as { profile: Profile2 }).profile, bad = () => stored().facts.roles[0].bullets.find((b) => b.text.includes("[link]"))!;
  // 1. the page saves it back "verified", text unchanged (a keystroke and a delete)
  const view = (PS.loadProfile(db) as { profile: Profile }).profile; view.roles[0].bullets.forEach((b) => { b.status = "verified"; });
  ok("rule: the page's save with the status ticked but the text unchanged is accepted, and the STORED bullet stays review", PS.saveProfile(db, JSON.parse(JSON.stringify(view)), new Date(T1)).ok && bad().meta.trust === "review");
  ok("rule: the stored view, the persona and the rendered CV carry no placeholder line; the clean bullet is on the CV", (PS.loadProfile(db) as { profile: Profile }).profile.roles[0].bullets.find((b) => b.text.includes("[link]"))!.status === "draft" && !profileToPersona((PS.loadProfile(db) as { profile: Profile }).profile, NOW).bullets.some((b) => b.text.includes("[link]")) && !page(stored()).includes("[link]") && page(stored()).includes("3,600 subscribers"));
  // saving a trusted copy straight through the v2 API is held back too
  const forced = JSON.parse(JSON.stringify(stored())) as Profile2; forced.facts.roles[0].bullets.forEach((b) => { b.meta.trust = "trusted"; });
  ok("rule: saveProfileV2 of a trusted placeholder bullet stores it as review", PS.saveProfileV2(db, forced, new Date(T1)).ok && bad().meta.trust === "review");
  // 2. a card action the card does not offer
  const card = reviewCards(stored(), NOW).find((c) => c.key.startsWith("hidden-link:"))!, acc = applyCardAction(stored(), card.key, "accept", NOW), mer = applyCardAction(stored(), card.key, "merge", NOW);
  ok("rule: Accept (or Merge) on a hidden-link card is refused in code (the card offers only Edit and Dismiss), and nothing is trusted or printed", !!card && !acc.ok && (acc as { reason: string }).reason === "not_allowed" && !mer.ok && bad().meta.trust === "review" && !page(stored()).includes("[link]") && applyCardAction(stored(), card.key, "dismiss", NOW).ok);
  // once the person edits the placeholder away, the normal rules apply
  const fixed = (PS.loadProfile(db) as { profile: Profile }).profile; fixed.roles[0].bullets.find((b) => b.text.includes("[link]"))!.text = "Shared samples of my work on my own site"; fixed.roles[0].bullets.forEach((b) => { b.status = "verified"; });
  ok("rule: after the person edits the placeholder away and ticks it, it is trusted and printed", PS.saveProfile(db, fixed, new Date(T1)).ok && page(stored()).includes("Shared samples of my work"));
  // 3. a role (company/title/location) that holds a placeholder is never trusted
  const rr = mergeImportV2(emptyProfile2(T0), { roles: [{ title: "Engineer", company: "[link]", location: "Leeds", start_year: 2020, start_month: 1, end_year: null, end_month: null, current: true, bullets: [{ text: "Built the thing for 40 users", tags: [] }] }], skills: [], education: [] }, "Sam Example\n\nExperience\nEngineer at my portfolio https://portfolio.example.test/ 2020 - present\n- Built the thing for 40 users", { label: "CV", now: T0 });
  const role = rr.profile.facts.roles[0]; const db2 = openDb(":memory:"); migrate(db2, MIGRATIONS); rr.profile.locked.identity.name ||= "Sam Example"; PS.saveProfileV2(db2, rr.profile, new Date(T0));
  const st2 = (PS.loadProfileV2(db2) as { profile: Profile2 }).profile;
  ok("rule: a role whose company is a placeholder is review (at import and as stored), is not in the persona, and its bullets cannot reach the CV", role.meta.trust === "review" && st2.facts.roles[0].meta.trust === "review" && profileToPersona(toV1View(st2), NOW).bullets.length === 0 && !page(st2).includes("[link]") && !page(st2).includes("Built the thing"));
  const f2 = JSON.parse(JSON.stringify(st2)) as Profile2; f2.facts.roles[0].meta.trust = "trusted"; f2.facts.roles[0].location = "[phone]";
  ok("rule: forcing a role trusted through the v2 save is held back too", PS.saveProfileV2(db2, f2, new Date(T1)).ok && (PS.loadProfileV2(db2) as { profile: Profile2 }).profile.facts.roles[0].meta.trust === "review");
}
{ // wording of the cards and of the start gate, and a held role
  const { reviewCards, applyCardAction } = await import("../src/profile-review.ts"), { meetsStartGate } = await import("../src/profile.ts"), { toV1View } = await import("../src/profile-v2.ts"), PS = await import("../src/store/profile-store.ts"), { openDb } = await import("../src/store/db.ts"), { migrate } = await import("../src/store/migrate.ts"), { MIGRATIONS } = await import("../src/store/schema.ts");
  const raw = ["Sam Example", "", "Experience", "Marketing Executive, Acme Retail, Leeds, 2019 - present", "- Ran the newsletter for 3,600 subscribers", "- See my portfolio at https://portfolio.example.test/ for samples"].join("\n");
  const answer = { roles: [{ title: "Marketing Executive", company: "Acme Retail", location: "Leeds", start_year: 2019, start_month: 1, end_year: null, end_month: null, current: true, bullets: [{ text: "Ran the newsletter for 3,600 subscribers", tags: [] }, { text: "A second achievement with 12 numbers", tags: [] }, { text: "A third achievement with 7 numbers", tags: [] }, { text: "See my portfolio at [link] for samples", tags: [] }] }], skills: [], education: [] };
  const p = mergeImportV2(emptyProfile2(T0), answer, raw + "\n- A second achievement with 12 numbers\n- A third achievement with 7 numbers", { label: "CV", now: T0 }).profile;
  const card = reviewCards(p, new Date(T0)).find((c) => c.key.startsWith("hidden-link:"))!;
  ok("wording: the card says the line contains placeholder text (such as \"[link]\") that must be removed or rewritten, not that a link was hidden", /contains placeholder text \(such as "\[link\]"\)/.test(card.message) && /remove or rewrite it/.test(card.message) && !/was hidden/.test(card.message));
  const v = toV1View(p); v.identity.email = "a@example.org"; v.rules.location = { current: "Leeds", targets: [], workModes: ["remote"], cvLocationLines: ["Leeds"] }; v.rules.seniority.levels = ["mid"]; v.rules.workAuthorisedCountries = ["GB"]; v.roles[0].bullets = v.roles[0].bullets.filter((b) => !b.text.startsWith("A third"));
  const g = meetsStartGate(v);
  ok("wording: when the gate is short of achievements because one is on hold, it says so", !g.ok && g.missing.some((m) => /at least 3 verified bullets \(one is on hold because it contains placeholder text/.test(m)));
  // a held role: no generic Accept, its bullets do not count
  const rp = mergeImportV2(emptyProfile2(T0), { roles: [{ title: "Engineer", company: "[link]", location: "Leeds", start_year: 2020, start_month: 1, end_year: null, end_month: null, current: true, bullets: ["One thing for 10 users", "Two thing for 20 users", "Three thing for 30 users"].map((text) => ({ text, tags: [] })) }], skills: [], education: [] }, "Sam Example\n\nExperience\nEngineer at my portfolio https://portfolio.example.test/ 2020 - present\n- One thing for 10 users\n- Two thing for 20 users\n- Three thing for 30 users", { label: "CV", now: T0 }).profile;
  const rcards = reviewCards(rp, new Date(T0)), hr = rcards.find((c) => c.key.startsWith("hidden-role:"))!, gen = rcards.find((c) => c.key === "needs-review:roles");
  const rv = toV1View(rp); rv.identity.email = "a@example.org"; rv.rules.location = v.rules.location; rv.rules.seniority.levels = ["mid"]; rv.rules.workAuthorisedCountries = ["GB"]; rv.roles[0].bullets.forEach((b) => { b.status = "verified"; });
  ok("held role: its card says it contains placeholder text and offers only Edit and Dismiss; the generic role Accept does not list it; accepting is refused", !!hr && /contains placeholder text/.test(hr.message) && hr.options.join() === "edit,dismiss" && !gen && !applyCardAction(rp, hr.key, "accept", new Date(T0)).ok);
  ok("gate: verified bullets of a role that is not itself trusted do not count (and the gate says why)", !meetsStartGate(rv).ok && meetsStartGate(rv).missing.some((m) => /at least 3 verified bullets/.test(m)) && meetsStartGate(rv).missing.some((m) => /on hold/.test(m)));
  // a stored v3 row with a missing part is a normal damaged profile, not a crash
  const db = openDb(":memory:"); migrate(db, MIGRATIONS); const broken = JSON.parse(JSON.stringify(p)); delete broken.lenses;
  db.run("INSERT INTO profile(id, doc, profile_format, updated_at) VALUES (1, ?, 3, ?)", JSON.stringify(broken), T0);
  const ld = PS.loadProfileV2(db);
  ok("damaged: a stored row without `lenses` is reported with the normal 'lenses is missing' response (no exception)", ld.status === "damaged" && /lenses is missing/.test((ld as { reason: string }).reason));
  const sv = PS.saveProfileV2(db, broken, new Date(T1)); ok("damaged: saving such a document is refused with the same reason, not a crash", !sv.ok && /lenses is missing/.test((sv as { errors: string[] }).errors.join()));
}
{ // [name] is a redaction placeholder too: a fact holding it is never trusted, and the proposed name still reaches the person locally
  const { reviewCards } = await import("../src/profile-review.ts");
  const raw = ["Jane Doe", "", "Experience", "Marketing Executive, Acme Retail, Leeds, 2019 - present", "- Ran the launch with Jane Doe for 3,600 subscribers"].join("\n");
  const r = mergeImportV2(emptyProfile2(T0), { roles: [{ title: "Marketing Executive", company: "Acme Retail", location: "Leeds", start_year: 2019, start_month: 1, end_year: null, end_month: null, current: true, bullets: [{ text: "Ran the launch with [name] for 3,600 subscribers", tags: [] }] }], skills: [], education: [] }, raw, { label: "CV", now: T0 });
  ok("name placeholder: the proposed name is still returned locally; a bullet holding [name] is review (never trusted) with the edit/dismiss card", r.proposedName === "Jane Doe" && r.profile.facts.roles[0].bullets[0].meta.trust === "review" && reviewCards(r.profile, new Date(T0)).some((c) => c.key.startsWith("hidden-link:") && c.options.join() === "edit,dismiss"));
}
console.log(failures === 0 ? "\nall profile-import-v2 tests passed" : `\n${failures} profile-import-v2 test(s) FAILED`); process.exit(failures === 0 ? 0 : 1);
