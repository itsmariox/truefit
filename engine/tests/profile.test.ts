// Offline tests for the structured profile (phase 1 step 2): validation, start gate, years, and above all that nothing
// untrusted (drafts, Do-not-use items, identity, smuggled contact details) can reach text a model sees. Fixtures only; no real data.
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const dir = path.dirname(fileURLToPath(import.meta.url));
const { validateProfile, meetsStartGate, claimedYearsMax, profileToPersona } = await import("../src/profile.ts");
const { quoteExists } = await import("../src/checks.ts");
type P = import("../src/profile.ts").Profile;
const load = (f: string): P => JSON.parse(readFileSync(path.join(dir, "fixtures", f), "utf8"));
const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x));
let failures = 0;
const ok = (name: string, cond: boolean) => { if (!cond) failures++; console.log((cond ? "PASS " : "FAIL ") + name); };

const priya = load("profile-priya.json"), sam = load("profile-sam.json");
const NOW = new Date("2026-11-16T12:00:00Z");
for (const [label, p] of [["priya", priya], ["sam", sam]] as const) {
  const persona = profileToPersona(p, NOW);
  const everything = [persona.text, persona.stories, ...persona.bullets.map((b) => b.text), ...persona.skills.allowed, [...persona.numbers].join(" ")].join("\n");
  ok(`${label}: the fixture is a valid profile`, validateProfile(p).length === 0);
  ok(`${label}: no draft, canary or unverified item reaches the model text, bullets, skills, headlines or numbers`, !/CANARY/.test(everything) && !persona.numbers.has("9137") && !persona.numbers.has("7741"));
  ok(`${label}: identity never reaches the model text (name, email, phone, LinkedIn)`, !/priya|nair|okafor|sam\b|@example\.com|07700|linkedin/i.test(persona.text + persona.stories));
  ok(`${label}: every verified bullet is a verbatim substring of the text, so evidence quotes can be checked`, p.roles.filter((r) => r.status === "verified").flatMap((r) => r.bullets).filter((b) => b.status === "verified").every((b) => persona.text.includes(b.text) && quoteExists(persona.text, b.text)));
  ok(`${label}: the persona has the shape the old engine reads`, persona.bullets.every((b) => b.status === "confirmed" && typeof b.employer === "string") && persona.files && persona.numbers instanceof Set);
  ok(`${label}: the hash is stable`, profileToPersona(p, NOW).hash === persona.hash && persona.hash.length === 16);
}

const pp = profileToPersona(priya, NOW), ps = profileToPersona(sam, NOW);
ok("a verified bullet under a draft role is not selectable", !pp.bullets.some((b) => b.id === "pd1") && !pp.bullets.some((b) => b.employer === "draftco"));
ok("draft skills and draft education are not allowed, but the code can see the draft skill", !pp.skills.allowed.includes("CANARY-DRAFT-SKILL") && pp.skills.unverified.includes("CANARY-DRAFT-SKILL") && !pp.text.includes("CANARY-DRAFT-EDU"));
ok("do-not-use: phrases, removed skills and gaps are code-only, never in the text", pp.forbiddenPhrases.includes("Head of Marketing") && pp.forbiddenPhrases.includes("CANARY-FORBIDDEN-PHRASE") && pp.skills.removed.includes("Photoshop") && pp.skills.knownGaps.includes("paid social advertising") && !/Photoshop|Head of Marketing|paid social/.test(pp.text));
ok("numbers come from verified bullets only: bullet numbers yes, dates and salary no", pp.numbers.has("3600") && pp.numbers.has("1200") && pp.numbers.has("15000") && !pp.numbers.has("2021") && !pp.numbers.has("28500"));
ok("special characters survive verbatim (pound, percent, ampersand, curly apostrophe)", pp.bullets.find((b) => b.id === "pn3")!.text.includes("£15,000") && pp.bullets.find((b) => b.id === "pn4")!.text.includes("Instagram & Facebook") && pp.bullets.find((b) => b.id === "pb3")!.text.includes("customers’") && ps.bullets.find((b) => b.id === "sw1")!.text.includes("group’s") && pp.bullets.find((b) => b.id === "pn4")!.text.includes("22%"));
ok("stories: only verified stories, only for interview prep, not in the text", pp.stories.includes("weekly report") && !pp.text.includes("Situation:") && ps.stories === "");
ok("rules are in the text; the salary floor is not a number the summary may use", pp.text.includes("GBP 28,500") && pp.text.includes("Leeds, UK"));
ok("availability is optional: shown in the text only when filled in, never counted as a number, and a contact detail in it is refused", pp.text.includes("- Availability: Available with one month notice") && !ps.text.includes("Availability") && (() => { const a = clone(priya); delete a.rules.availability; const b = clone(priya); b.rules.availability = "Start on 14 February or in 30 days"; return [...profileToPersona(a, NOW).numbers].join() === [...profileToPersona(b, NOW).numbers].join(); })() && (() => { const m = clone(priya); m.rules.availability = "call me on 07700 900555"; return validateProfile(m).some((e) => /rules\.availability contains/.test(e)); })());

// changing a draft does not change the hash; changing a verified bullet does
const draftEdit = clone(priya); draftEdit.roles[0].bullets[4].text = "CANARY-DRAFT-BULLET something else 5555";
const verifiedEdit = clone(priya); verifiedEdit.roles[0].bullets[0].text += " Extra.";
ok("the hash ignores drafts and follows verified content", profileToPersona(draftEdit, NOW).hash === pp.hash && profileToPersona(verifiedEdit, NOW).hash !== pp.hash);

// start gate
ok("start gate: both fictional profiles pass; the career changer sits exactly on the 3-bullet edge", meetsStartGate(priya).ok && meetsStartGate(sam).ok && sam.roles[0].bullets.filter((b) => b.status === "verified").length === 3);
const gate1 = clone(sam); gate1.roles[0].bullets[2].status = "draft";
const gate2 = clone(sam); gate2.rules.location.cvLocationLines = [];
const gate3 = clone(sam); gate3.rules.workAuthorisedCountries = [];
const g1 = meetsStartGate(gate1), g2 = meetsStartGate(gate2), g3 = meetsStartGate(gate3);
ok("start gate: a 4th-to-3rd bullet slip, a missing location line or a missing right to work each block it with a plain reason", !g1.ok && g1.missing[0].includes("3 verified bullets") && !g2.ok && g2.missing[0].includes("where you are") && !g3.ok && g3.missing[0].includes("without sponsorship"));
const gate4 = clone(sam); delete gate4.identity.email; const gate5 = clone(sam); gate5.identity.country = " ";
const g4 = meetsStartGate(gate4), g5 = meetsStartGate(gate5);
ok("start gate: a missing email or country blocks it with one plain reason", !g4.ok && g4.missing.join("|") === "your email and country" && !g5.ok && g5.missing.join("|") === "your email and country");

// years of employment
ok("claimed years: overlaps counted once, drafts ignored, ongoing roles run to today (priya 99 months -> 9, sam 123 months -> 11)", claimedYearsMax(priya, NOW) === 9 && claimedYearsMax(sam, NOW) === 11);

// validation catches the things that must never get through
const bad = (mut: (p: P) => void, re: RegExp, opts?: { requireDates?: boolean }) => { const p = clone(priya); mut(p); return validateProfile(p, opts).some((e) => re.test(e)); };
ok("validation: an email in a bullet, a phone number in a story and a LinkedIn link in a skill are all reported", bad((p) => { p.roles[0].bullets[0].text += " Contact me at x@y.co"; }, /bullet pn1 contains an email/) && bad((p) => { p.roles[0].story!.text += " Call 07700 900999"; }, /story of northfield contains/) && bad((p) => { p.skills[0].name = "linkedin.com/in/x"; }, /skill .* contains/));
ok("validation: repeated bullet ids, repeated role ids and bad statuses are reported", bad((p) => { p.roles[1].bullets[0].id = "pn1"; }, /bullet id "pn1" is missing or repeated/) && bad((p) => { p.roles[1].id = "northfield"; }, /role id/) && bad((p) => { (p.roles[0].bullets[0] as any).status = "confirmed"; }, /status "confirmed"/));
ok("validation: a role ending before it starts, a wrong schema version and missing dates are reported", bad((p) => { p.roles[1].end = { y: 2010, m: 1 }; }, /ends before it starts/) && bad((p) => { p.schemaVersion = 2; }, /schemaVersion/) && bad((p) => { p.roles[1].start = null; }, /start date missing/) && !bad((p) => { p.roles[1].start = null; }, /start date missing/, { requireDates: false }));
// second line of defence: even if validation were skipped, a smuggled contact detail is masked before reaching the text
const smuggled = clone(priya); smuggled.roles[0].bullets[0].text += " Write to secret.person@example.org or 07700 900777";
const sp = profileToPersona(smuggled, NOW);
ok("a contact detail smuggled into a bullet is masked out of the model text and the bullet copy", !/secret\.person|900777/.test(sp.text + sp.bullets.map((b) => b.text).join(" ")));

// ---------- v0.0.2: work authorisation as countries, levels, own venture, contact fields ----------
{
  const C = await import("../src/profile-countries.ts"), U = await import("../src/profile-upgrade.ts");
  const parse = U.parseWorkAuthorisation, j = JSON.stringify;
  ok("right to work text: a clear sentence maps to the country (UK -> GB), several countries map in order, the EU maps to the EU/EEA group", j(parse("I have the right to work in the UK")) === '["GB"]' && j(parse("Authorised to work in the UK and Ireland.")) === '["GB","IE"]' && j(parse("I am authorized to work in the US, Canada & the EU")) === '["US","CA","EU/EEA"]' && j(parse("Citizen of Spain")) === '["ES"]' && j(parse("UK citizen")) === '["GB"]' && j(parse("Right to work in España")) === '["ES"]');
  const never = ["Needs sponsorship in the UK", "I need sponsorship in the UK", "I have the right to work in the UK but need sponsorship", "Right to work in the UK on a Skilled Worker visa", "Right to work in the UK without sponsorship", "No sponsorship needed, UK", "Graduate visa, work in the UK until 2027", "Not authorised to work in the UK", "I do not have the right to work in the UK", "Right to work in the UK (settled status)", "Pending right to work in the UK", "Right to work in Narnia", "Right to work in Europe", "Irish citizen (Common Travel Area)", "", "   ", "Happy to relocate", "I can work anywhere", "My partner is eligible to work in the UK", "I previously had the right to work in the UK", "I had the right to work in the UK", "I may have the right to work in the UK", "I will need the right to work in the UK", "I hope to get the right to work in the UK", "My wife is a UK citizen", "I have the right to work in the UK. My partner is eligible to work in Spain", "Eligible to work in the UK next year, soon"];
  ok("right to work text: a plain nationality + citizen maps (British citizen -> GB, Irish citizen -> IE), the negatives next to it still do not", j(parse("British citizen")) === '["GB"]' && j(parse("I am a British citizen")) === '["GB"]' && j(parse("Irish citizen")) === '["IE"]' && parse("Not a British citizen").length === 0 && parse("My partner is a British citizen").length === 0 && parse("I was a British citizen").length === 0 && parse("Martian citizen").length === 0);
  ok("right to work text: inherited object keys are not nationalities (constructor citizen, __proto__ citizen, toString citizen, hasOwnProperty citizen -> empty); citizenship maps that one country only", ["constructor citizen", "__proto__ citizen", "toString citizen", "hasOwnProperty citizen", "valueOf national"].every((t) => parse(t).length === 0) && j(parse("British citizen")) === '["GB"]');
  ok("right to work text: anything about sponsorship, a visa, a condition, a negative, an unknown place or no clear statement maps to NOTHING", never.every((t) => parse(t).length === 0));
  ok("right to work text: a needs-sponsorship tick always wins over a positive sentence", parse("I have the right to work in the UK", true).length === 0);
  ok("countries: names, codes and native names all find the country", C.resolveCountry("ES") === "ES" && C.resolveCountry("es") === "ES" && C.resolveCountry("España") === "ES" && C.resolveCountry("Deutschland") === "DE" && C.resolveCountry("united kingdom") === "GB" && C.resolveCountry("UK") === "GB" && C.resolveCountry("USA") === "US" && C.resolveCountry("日本") === "JP" && C.resolveCountry("Narnia") === null && C.resolveCountry("EU") === "EU/EEA");
  ok("countries: search ranks an exact code first, then prefixes; the group token is findable; chosen ones are left out", C.findCountries("es")[0].code === "ES" && C.findCountries("espa")[0].code === "ES" && C.findCountries("eu")[0].code === "EU/EEA" && C.findCountries("unit").some((c) => c.code === "GB") && !C.findCountries("espa", 8, ["ES"]).some((c) => c.code === "ES") && C.findCountries("").length === 0);
  ok("countries: the EU/EEA group expands to 30 member codes (27 EU plus Iceland, Liechtenstein, Norway; not Switzerland or the UK) and authorisedIn follows it", C.expandCountries(["EU/EEA", "GB"]).length === 31 && !C.expandCountries(["EU/EEA"]).includes("CH") && C.authorisedIn(["EU/EEA"], "NO") && C.authorisedIn(["EU/EEA"], "ES") && !C.authorisedIn(["EU/EEA"], "GB") && C.authorisedIn(["GB"], "GB"));
  ok("countries: the CV line is English, in the person's order, and empty for an empty list", C.authorisedLine(["GB", "EU/EEA"]) === "Authorised to work in: United Kingdom, EU/EEA" && C.authorisedLine(["ES"]) === "Authorised to work in: Spain" && C.authorisedLine([]) === "");
  ok("currencies: ISO 4217 codes are known; search finds pound and euro", C.isCurrencyCode("GBP") && C.isCurrencyCode("EUR") && !C.isCurrencyCode("gbp") && !C.isCurrencyCode("XXXX") && C.findCurrencies("pound").some((c) => c.code === "GBP") && C.findCurrencies("EUR")[0].code === "EUR" && C.findCurrencies("")[0].code === "GBP");
  // the start gate and validation
  const g = (f: (p: P) => void) => { const p = clone(sam); f(p); return meetsStartGate(p); };
  ok("start gate: no level you'd take blocks it, with the plain reason", !g((p) => { p.rules.seniority.levels = []; }).ok && g((p) => { p.rules.seniority.levels = []; }).missing.join("|") === "at least one level you'd take");
  ok("start gate: no country AND no 'sponsorship everywhere' blocks it; either one opens it", !g((p) => { p.rules.workAuthorisedCountries = []; }).ok && g((p) => { p.rules.workAuthorisedCountries = []; p.rules.sponsorshipEverywhere = true; }).ok && g((p) => { p.rules.workAuthorisedCountries = ["ES"]; }).ok);
  const bad = (f: (p: P) => void) => { const p = clone(sam); f(p); return validateProfile(p, { requireDates: false }); };
  ok("validation: a country must be a real code (or EU/EEA), no repeats, and not together with 'sponsorship everywhere'", bad((p) => { p.rules.workAuthorisedCountries = ["UK"]; }).length === 1 && bad((p) => { p.rules.workAuthorisedCountries = ["ES", "ES"]; }).length === 1 && bad((p) => { p.rules.sponsorshipEverywhere = true; }).length === 1 && bad((p) => { p.rules.workAuthorisedCountries = ["EU/EEA", "DE"]; }).length === 0);
  ok("validation: the pay floor needs a number and an ISO 4217 currency", bad((p) => { p.rules.salaryFloor = { amount: 50000, currency: "EUR" }; }).length === 0 && bad((p) => { p.rules.salaryFloor = { amount: 50000, currency: "pounds" }; }).length === 1 && bad((p) => { p.rules.salaryFloor = { amount: -1, currency: "EUR" }; }).length === 1);
  // what a model sees
  const pt = profileToPersona(priya, NOW).text, st = profileToPersona((() => { const p = clone(priya); p.rules.workAuthorisedCountries = []; p.rules.sponsorshipEverywhere = true; return p; })(), NOW).text;
  ok("the Rules text says where the person can work without sponsorship (and that anywhere else needs it), has no 'Roles to avoid' or avoided levels, and no contact details", pt.includes("- Right to work: can work without a visa or sponsorship in United Kingdom; anywhere else needs sponsorship") && !/Roles to avoid|Avoid:/.test(pt) && st.includes("- Right to work: needs sponsorship in every country") && !pt.includes(priya.identity.email ?? "@@"));
  // own venture
  const vp = clone(priya); vp.roles[0].ownVenture = true; vp.roles[1].bullets[0].tags.push("venture-only");
  const vb = profileToPersona(vp, NOW).bullets;
  ok("own venture: every bullet of an own-venture role is venture-only; a bullet tagged 'venture-only' in another role still is; others are not", vp.roles[0].bullets.filter((b) => b.status === "verified").every((b) => vb.find((x) => x.id === b.id)!.ventureOnly) && vb.find((x) => x.id === vp.roles[1].bullets[0].id)!.ventureOnly && !vb.find((x) => x.id === vp.roles[1].bullets[1].id)!.ventureOnly);
  { // topic tags are not shown to the agents any more (task D, measured live); the own-venture cue still is, on exactly the venture bullets
    const lines = profileToPersona(vp, NOW).text.split("\n").filter((l) => /^- \[/.test(l)), cue = (id: string) => lines.find((l) => l.startsWith(`- [${id}] `))!;
    const venture = [...vp.roles[0].bullets.filter((b) => b.status === "verified").map((b) => b.id), vp.roles[1].bullets[0].id], plain = vp.roles[1].bullets[1].id;
    ok("persona text: no topic tags in any bullet line; '[venture-only]' sits right after the id on every own-venture bullet and on a bullet marked venture-only in another role, and on no other bullet", lines.length > 0 && venture.every((id) => cue(id).startsWith(`- [${id}] [venture-only] `)) && !/^- \[[^\]]+\] \[(?!venture-only\])/.test(cue(plain)) && lines.every((l) => !/\[(email|growth|analytics|reporting|events|ops|content|social|customer)\]/.test(l)) && !cue(plain).includes("venture-only"));
  }
  // CV header: contact fields and the right-to-work line from the countries
  const { renderCvHtml } = await import("../src/cv/html.ts"), { expectationsFor } = await import("../src/cv/ats.ts"), { loadFonts } = await import("../src/cv/render.ts"), { buildSelection, SUMMARY } = await import("./helpers.ts");
  const fonts = await loadFonts(), hp = clone(priya); hp.identity.github = "github.com/priya-example"; hp.identity.website = "https://priya.example.org"; hp.rules.workAuthorisedCountries = ["GB", "EU/EEA"];
  const sel = (p: P) => buildSelection(profileToPersona(p, NOW), SUMMARY), page = (p: P) => { const h = renderCvHtml(p, sel(p), { fonts }); return h.slice(h.indexOf("<body>")); };
  ok("CV: the right-to-work line is always printed from the countries; the GitHub and website links are in the header", page(hp).includes("Authorised to work in: United Kingdom, EU/EEA") && page(hp).includes("github.com/priya-example") && page(hp).includes("priya.example.org") && expectationsFor(hp, sel(hp)).rightToWork === "Authorised to work in: United Kingdom, EU/EEA");
  const none = clone(priya); none.rules.workAuthorisedCountries = []; none.rules.sponsorshipEverywhere = true;
  ok("CV: an empty list prints no right-to-work line at all, and the checker does not expect one", !page(none).includes("Authorised to work") && expectationsFor(none, sel(none)).rightToWork === undefined);
}

console.log(failures === 0 ? "\nall profile tests passed" : `\n${failures} profile test(s) FAILED`);
process.exit(failures === 0 ? 0 : 1);
