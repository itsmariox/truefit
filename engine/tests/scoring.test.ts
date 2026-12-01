const { placeItem, canTake, jobMatch, skillsFit, scoreJob, normaliseExtraction, emptyExtracted, jobRegion, quoteInAd, matchSummary } = await import("../src/scoring.ts");
type PR = Parameters<typeof canTake>[0]; type EX = Parameters<typeof canTake>[1];
// A table of cases for the three scores (pure functions: no model, no files). Each row says what it proves.
let failures = 0;
const ok = (name: string, cond: boolean, extra = "") => { if (!cond) failures++; console.log((cond ? "PASS " : "FAIL ") + name + (cond ? "" : ` ${extra}`)); };

const person = (o: Partial<PR> = {}): PR => ({ salaryFloor: null, workModes: [], current: "", targets: [], levels: [], authorised: [], sponsorshipEverywhere: false, livingCountry: null, ...o });
const ad = (o: Partial<EX> = {}): EX => ({ ...emptyExtracted(), ...o });
const sp = (status: "offered" | "not_offered" | "must_have_right", quote: string, scope: string[] | "all" = "all") => ({ scope, status, quote });

// ---------- Can you take it ----------
const TAKE: [string, PR, EX, string][] = [
  ["in the list -> ok", person({ authorised: ["GB"] }), ad({ countries: ["GB"] }), "ok"],
  ["EU/EEA group covers an EU country", person({ authorised: ["EU/EEA"] }), ad({ countries: ["DE"] }), "ok"],
  ["EU/EEA group covers Norway", person({ authorised: ["EU/EEA"] }), ad({ countries: ["NO"] }), "ok"],
  ["not in the list + sponsorship offered -> ok", person({ authorised: ["GB"] }), ad({ countries: ["DE"], sponsorship: [sp("offered", "we sponsor visas")] }), "ok"],
  ["not in the list + not offered -> blocked", person({ authorised: ["GB"] }), ad({ countries: ["DE"], sponsorship: [sp("not_offered", "no visa sponsorship")] }), "blocked"],
  ["not in the list + must already have the right -> blocked", person({ authorised: ["GB"] }), ad({ countries: ["US"], sponsorship: [sp("must_have_right", "must have the right to work in the US")] }), "blocked"],
  ["not in the list + not stated -> unclear", person({ authorised: ["GB"] }), ad({ countries: ["US"] }), "unclear"],
  ["no country stated -> unclear", person({ authorised: ["GB"] }), ad({}), "unclear"],
  ["remote with no hiring country -> unclear", person({ authorised: ["GB"] }), ad({ workMode: "remote" }), "unclear"],
  ["remote for a wide region only (EMEA) -> unclear", person({ authorised: ["GB"] }), ad({ workMode: "remote", remote: { restricted: false, countries: [], vague: true } }), "unclear"],
  ["remote restricted to a named country the person can work in -> ok", person({ authorised: ["GB"] }), ad({ workMode: "remote", remote: { restricted: true, countries: ["GB"], vague: false } }), "ok"],
  ["remote restricted to a country the person cannot work in, no sponsorship -> blocked", person({ authorised: ["GB"] }), ad({ workMode: "remote", remote: { restricted: true, countries: ["US"], vague: false }, sponsorship: [sp("not_offered", "no sponsorship")] }), "blocked"],
  ["several countries: any in the list -> ok", person({ authorised: ["GB"] }), ad({ countries: ["DE", "GB", "FR"] }), "ok"],
  ["several countries: none in the list, all refuse -> blocked", person({ authorised: ["GB"] }), ad({ countries: ["DE", "FR"], sponsorship: [sp("not_offered", "no sponsorship")] }), "blocked"],
  ["several countries: sponsorship offered for ONE of them -> ok, naming it", person({ authorised: ["GB"] }), ad({ countries: ["DE", "FR"], sponsorship: [sp("offered", "we sponsor in Germany", ["DE"]), sp("not_offered", "not in France", ["FR"])] }), "ok"],
  ["conflicting sponsorship text for the same country -> unclear", person({ authorised: ["GB"] }), ad({ countries: ["DE"], sponsorship: [sp("offered", "we sponsor visas"), sp("not_offered", "we do not sponsor visas")] }), "unclear"],
  ["sponsorshipEverywhere: a country in the (empty) list still counts as not in it -> blocked when refused", person({ authorised: [], sponsorshipEverywhere: true }), ad({ countries: ["GB"], sponsorship: [sp("not_offered", "no sponsorship")] }), "blocked"],
  ["sponsorshipEverywhere even if the list were not empty -> not in the list", person({ authorised: ["GB"], sponsorshipEverywhere: true }), ad({ countries: ["GB"] }), "unclear"],
  ["sponsorshipEverywhere + sponsorship offered -> ok", person({ authorised: [], sponsorshipEverywhere: true }), ad({ countries: ["GB"], sponsorship: [sp("offered", "visa sponsorship available")] }), "ok"],
  ["an EU ad does NOT reach Norway (EEA only): EU remote vs a Norway-only list, refused", person({ authorised: ["NO"] }), ad({ workMode: "remote", remote: { restricted: true, countries: jobRegion("EU") && "codes" in jobRegion("EU")! ? (jobRegion("EU") as { codes: string[] }).codes : [], vague: false }, sponsorship: [sp("not_offered", "no sponsorship")] }), "blocked"],
];
for (const [name, p, e, want] of TAKE) { const t = canTake(p, e); ok(`take: ${name}`, t.status === want, `got ${t.status}: ${t.reason}`); }
{
  const t = canTake(person({ authorised: ["GB"] }), ad({ countries: ["DE", "FR"], sponsorship: [sp("offered", "we sponsor in Germany", ["DE"]), sp("not_offered", "not in France", ["FR"])] }));
  ok("take: the note names which country offers sponsorship", /Germany/.test(t.reason) && !/France/.test(t.reason) && t.countries.join() === "DE", t.reason);
  const c = canTake(person({ authorised: ["GB"] }), ad({ countries: ["DE"], sponsorship: [sp("offered", "we sponsor visas"), sp("not_offered", "we do not sponsor visas")] }));
  ok("take: a conflict keeps BOTH quotes", c.quotes.length === 2 && c.quotes.includes("we sponsor visas") && c.quotes.includes("we do not sponsor visas"));
  const b = canTake(person({ authorised: ["GB"] }), ad({ countries: ["DE"], sponsorship: [sp("not_offered", "no visa sponsorship")] }));
  ok("take: a blocked result carries the ad's quote", b.quotes[0] === "no visa sponsorship");
  const o = canTake(person({ authorised: ["GB"] }), ad({ countries: ["DE", "GB", "FR"] }));
  ok("take: several countries: the note says which one is in the list", /United Kingdom/.test(o.reason) && o.countries.join() === "GB", o.reason);
  ok("take: EU region = the 27 members, never the EEA-only three", (jobRegion("EU") as { codes: string[] }).codes.length === 27 && !(jobRegion("EU") as { codes: string[] }).codes.includes("NO") && (jobRegion("EEA") as { codes: string[] }).codes.length === 30);
  ok("take: EU/EEA person works in an EU-only ad", canTake(person({ authorised: ["EU/EEA"] }), ad({ workMode: "remote", remote: { restricted: true, countries: (jobRegion("EU") as { codes: string[] }).codes, vague: false } })).status === "ok");
  ok("take: a Norway-only person is NOT covered by an EU-wide remote ad with no sponsorship statement", canTake(person({ authorised: ["NO"] }), ad({ workMode: "remote", remote: { restricted: true, countries: (jobRegion("EU") as { codes: string[] }).codes, vague: false } })).status === "unclear");
}

// ---------- Job match ----------
const salary = (min: number | null, max: number | null, currency: string | null = "GBP", period = "year") => ({ min, max, currency, period: period as never, quote: "x" });
const pay = (floor: number, s: EX["salary"], cur = "GBP") => jobMatch(person({ salaryFloor: { amount: floor, currency: cur } }), ad({ salary: s })).items[0];
const PAY: [string, ReturnType<typeof pay>["result"], ReturnType<typeof pay>][] = [
  ["yearly figure above the floor", "met", pay(50000, salary(60000, 60000))],
  ["yearly figure below the floor", "not_met", pay(50000, salary(40000, 40000))],
  ["monthly x12 meets the floor", "met", pay(50000, salary(4500, 4500, "GBP", "month"))],
  ["monthly x12 below the floor", "not_met", pay(50000, salary(3000, 3000, "GBP", "month"))],
  ["weekly x52", "met", pay(50000, salary(1100, 1100, "GBP", "week"))],
  ["daily is ambiguous -> unknown", "unknown", pay(50000, salary(400, 400, "GBP", "day"))],
  ["hourly is ambiguous -> unknown", "unknown", pay(50000, salary(30, 30, "GBP", "hour"))],
  ["unknown period -> unknown", "unknown", pay(50000, salary(60000, 60000, "GBP", "unknown"))],
  ["range: top meets the floor", "met", pay(50000, salary(45000, 60000))],
  ["range: top below the floor", "not_met", pay(50000, salary(30000, 45000))],
  ["range: whole range above the floor", "met", pay(50000, salary(55000, 65000))],
  ["different currency -> unknown", "unknown", pay(50000, salary(60000, 70000, "EUR"))],
  ["no currency on the ad -> unknown", "unknown", pay(50000, salary(60000, 70000, null))],
  ["pay not stated -> unknown", "unknown", pay(50000, null)],
  ["'from X' with X >= floor -> met", "met", pay(50000, salary(55000, null))],
  ["'from X' with X < floor -> unknown", "unknown", pay(50000, salary(45000, null))],
  ["'up to X' with X < floor -> not met", "not_met", pay(50000, salary(null, 45000))],
  ["'up to X' with X >= floor -> unknown", "unknown", pay(50000, salary(null, 60000))],
  ["euro floor and euro ad", "met", pay(50000, salary(60000, 60000, "EUR"), "EUR")],
];
for (const [name, want, got] of PAY) ok(`pay: ${name}`, got.result === want, `got ${got.result}: ${got.reason}`);
ok("pay: a range that starts below the floor says so", /starts below your floor/.test(pay(50000, salary(45000, 60000)).reason));
ok("pay: a different currency shows the ad's amount", /Different currency/.test(pay(50000, salary(60000, 70000, "EUR")).reason) && /€60,000/.test(pay(50000, salary(60000, 70000, "EUR")).reason), pay(50000, salary(60000, 70000, "EUR")).reason);

const one = (p: Partial<PR>, e: Partial<EX>) => jobMatch(person(p), ad(e)).items;
ok("mode: accepted", one({ workModes: ["remote", "hybrid"] }, { workMode: "remote" })[0].result === "met");
ok("mode: not accepted", one({ workModes: ["remote"] }, { workMode: "onsite" })[0].result === "not_met");
ok("mode: not stated -> unknown", one({ workModes: ["remote"] }, {})[0].result === "unknown");
ok("level: in the list", one({ levels: ["mid", "senior"] }, { level: "senior" })[0].result === "met");
ok("level: not in the list (there is no 'avoid' list: not listed = not met)", one({ levels: ["mid"] }, { level: "lead" })[0].result === "not_met");
ok("level: not stated -> unknown", one({ levels: ["mid"] }, {})[0].result === "unknown");
// place
ok("place on-site: same city", one({ current: "Leeds, UK" }, { workMode: "onsite", places: ["Leeds"], countries: ["GB"] })[0].result === "met");
ok("place on-site: a target city matches", one({ current: "Leeds", targets: ["London"] }, { workMode: "hybrid", places: ["Greater London"], countries: ["GB"] })[0].result === "met");
ok("place on-site: another city in the same country does not match a CITY entry", one({ current: "Leeds, UK" }, { workMode: "onsite", places: ["Manchester"], countries: ["GB"] })[0].result === "not_met");
ok("place on-site: a bare-country entry matches any city in it", one({ targets: ["Germany"] }, { workMode: "onsite", places: ["Berlin"], countries: ["DE"] })[0].result === "met");
ok("place on-site: the ad names only a country and the person listed cities -> unknown", one({ current: "Leeds" }, { workMode: "onsite", countries: ["GB"] })[0].result === "unknown");
ok("place on-site: nothing about place in the ad -> unknown", one({ current: "Leeds" }, { workMode: "onsite" })[0].result === "unknown");
ok("place remote: the hiring region includes a country the person can work in -> met", one({ current: "Leeds", authorised: ["GB"] }, { workMode: "remote", remote: { restricted: true, countries: ["GB", "IE"], vague: false } })[0].result === "met");
ok("place remote: hiring region the person cannot take (no sponsorship offered) -> not met; with nothing said about sponsorship -> unknown (it follows Can you take it)", one({ current: "Leeds", authorised: ["GB"] }, { workMode: "remote", remote: { restricted: true, countries: ["US"], vague: false }, sponsorship: [sp("not_offered", "no sponsorship")] })[0].result === "not_met" && one({ current: "Leeds", authorised: ["GB"] }, { workMode: "remote", remote: { restricted: true, countries: ["US"], vague: false } })[0].result === "unknown");
ok("place remote: hiring country unclear -> unknown", one({ current: "Leeds", authorised: ["GB"] }, { workMode: "remote" })[0].result === "unknown");
ok("place remote: EU/EEA person against an EU-wide ad -> met", one({ current: "Berlin", authorised: ["EU/EEA"] }, { workMode: "remote", remote: { restricted: true, countries: (jobRegion("EU") as { codes: string[] }).codes, vague: false } })[0].result === "met");
// unset preferences, counts
ok("match: unset preferences are left out", jobMatch(person(), ad({ workMode: "remote" })).items.length === 0);
ok("match: nothing to check -> 'unknown'", jobMatch(person(), ad()).summary === "unknown");
{
  const m = jobMatch(person({ workModes: ["remote"], levels: ["mid"], salaryFloor: { amount: 50000, currency: "GBP" }, current: "Leeds" }), ad({ workMode: "remote", level: "lead", remote: { restricted: false, countries: [], vague: false } }));
  ok("match: counts add up and read as '1 met · 1 not met · 2 unknown'", m.met === 1 && m.notMet === 1 && m.unknown === 2 && m.summary === "1 met · 1 not met · 2 unknown", m.summary);
  ok("match: zero categories are left out of the text", matchSummary({ met: 2, notMet: 0, unknown: 1 }) === "2 met · 1 unknown" && matchSummary({ met: 2, notMet: 1, unknown: 1 }) === "2 met · 1 not met · 1 unknown");
}

// ---------- Skills fit ----------
const req = (priority: string, rating: string) => ({ priority, rating });
ok("fit: formula (must 3, nice 1; strong 1, moderate .6, weak .25, missing 0)", skillsFit([req("must", "strong"), req("must", "moderate"), req("nice", "missing")]).percent === Math.round((100 * (3 + 1.8)) / 7));
ok("fit: rounded once at the end (not per requirement)", skillsFit([req("nice", "weak"), req("nice", "weak"), req("nice", "weak")]).percent === 25 && skillsFit([req("nice", "moderate"), req("nice", "weak")]).percent === 43);
ok("fit: all strong = 100, all missing = 0", skillsFit([req("must", "strong")]).percent === 100 && skillsFit([req("must", "missing")]).percent === 0);
ok("fit: zero rated requirements -> unknown (null), not 0%", skillsFit([]).percent === null && skillsFit(undefined).percent === null && skillsFit([{ priority: "must", rating: "???" }]).percent === null);

// ---------- the owner's example: remote ok, pay not stated, no sponsorship + needs it -> blocked / "1 met · 1 unknown" / skills % ----------
{
  // Only two preferences are set in this fixture (work modes and a pay floor); level and place are unset, so they are not counted.
  const p = person({ workModes: ["remote"], salaryFloor: { amount: 60000, currency: "GBP" }, authorised: ["GB"] });
  const e = ad({ workMode: "remote", remote: { restricted: true, countries: ["US"], vague: false }, salary: null, sponsorship: [sp("not_offered", "We are unable to offer visa sponsorship")] });
  const s = scoreJob(p, e, [req("must", "strong"), req("must", "weak"), req("nice", "missing")]);
  ok("owner's example: Can you take it = blocked", s.take.status === "blocked", s.take.reason);
  ok("owner's example: Job match = '1 met · 1 unknown'", s.match.summary === "1 met · 1 unknown", s.match.summary);
  ok("owner's example: Skills fit is computed from the requirements", s.fit.percent === Math.round((100 * (3 + 0.75)) / 7));
}

// ---------- extraction: quotes, countries, currencies, levels ----------
{
  const text = "Senior Analyst (remote, UK only). Salary £55,000 - £65,000 per year. We are unable to offer visa sponsorship. You must be based in the EU.";
  const raw = {
    countries: [{ name: "United Kingdom", quote: "remote, UK only" }, { name: "Germany", quote: "based in Berlin" }, { name: "Europe", quote: "based in the EU" }],
    places: [{ text: "Berlin", quote: "based in Berlin" }], work_mode: "remote", work_mode_quote: "remote, UK only",
    remote_regions: [{ text: "UK", quote: "UK only" }], salary: { stated: true, min: 55000, max: 65000, currency: "gbp", period: "year", quote: "£55,000 - £65,000 per year" },
    level: "senior", level_quote: "Senior Analyst", sponsorship: [{ scope: "all", status: "not_offered", quote: "unable to offer visa sponsorship" }, { scope: "all", status: "offered", quote: "visa sponsorship is available" }],
  };
  const { extracted: x, notes } = normaliseExtraction(raw, text);
  ok("extract: a country with a verified quote is kept, an unverified one is dropped", x.countries.join() === "GB" && notes.some((n) => /Germany/.test(n)));
  ok("extract: a place with an unverified quote is dropped", x.places.length === 0);
  ok("extract: a wide region (Europe) is not turned into countries", !x.countries.includes("DE"));
  ok("extract: remote region UK is a definite country", x.workMode === "remote" && x.remote.restricted && x.remote.countries.join() === "GB");
  ok("extract: salary is kept with an upper-case ISO currency", x.salary?.currency === "GBP" && x.salary.max === 65000);
  ok("extract: level kept", x.level === "senior");
  ok("extract: the exact-quote rule keeps the verified sponsorship and drops the invented opposite", x.sponsorship.length === 1 && x.sponsorship[0].status === "not_offered");
  const bad = normaliseExtraction({ ...raw, salary: { ...raw.salary, quote: "£99,000 a year" }, level: "senior", level_quote: "Principal" }, text).extracted;
  ok("extract: pay with an unverified quote -> unknown (null); level with an unverified quote -> unknown", bad.salary === null && bad.level === null);
  ok("extract: a bad currency code is kept as unknown currency", normaliseExtraction({ salary: { stated: true, min: 55000, max: 55000, currency: "pounds", period: "year", quote: "55,000" } }, "pay 55,000").extracted.salary?.currency === null);
  ok("extract: a range back to front is unknown", normaliseExtraction({ salary: { stated: true, min: 9, max: 2, currency: "GBP", period: "year", quote: "55,000" } }, "pay 55,000").extracted.salary === null);
  ok("extract: a 'visa sponsorship is available' quote does NOT pass against 'is not available'", quoteInAd("Visa sponsorship is not available.", "visa sponsorship is available") === false && quoteInAd("Visa sponsorship is not available.", "VISA sponsorship is not available") === true);
  ok("extract: a quote is ONE verbatim contiguous span: no ellipsis stitching (\"We do ... visa sponsorship.\" does not pass for \"We do not offer visa sponsorship.\")", quoteInAd("We do not offer visa sponsorship.", "We do ... visa sponsorship.") === false && quoteInAd("We offer visa support for the right person", "We offer visa … right person") === false && quoteInAd("We do not   offer\nvisa sponsorship.", "we do not offer visa sponsorship") === true);
  ok("extract: short quotes work when exact", quoteInAd("Based in the UK, hybrid", "the UK") === true);
  ok("extract: nothing raw at all gives an empty, unknown extraction", normaliseExtraction(undefined, text).extracted.countries.length === 0 && normaliseExtraction(null, "").extracted.workMode === "unknown");
  ok("region: EU / EEA / vague", (jobRegion("EU") as { codes: string[] }).codes.length === 27 && "vague" in (jobRegion("EMEA") as object) && "vague" in (jobRegion("Europe-based") as object) && jobRegion("Narnia") === null && (jobRegion("Berlin, Germany") as { codes: string[] }).codes[0] === "DE" && (jobRegion("UK") as { codes: string[] }).codes[0] === "GB");
}

// ---------- v0.0.2 review fixes ----------
{
  const T = "Based in London, UK. This role is remote. We do not offer visa sponsorship. Hiring in Ireland. Salary 55,000 to 65,000. Senior engineer.";
  const mk = (o: object) => normaliseExtraction({ countries: [], places: [], work_mode: "not_stated", work_mode_quote: "", remote_regions: [], salary: { stated: false }, level: "not_stated", level_quote: "", sponsorship: [], ...o }, T).extracted;
  ok("support: a quote about the UK does NOT establish an extracted Ireland (country dropped)", mk({ countries: [{ name: "Ireland", quote: "Based in London, UK" }] }).countries.length === 0 && mk({ countries: [{ name: "Ireland", quote: "Hiring in Ireland" }] }).countries.join() === "IE");
  ok("support: a work-mode quote must say that mode", mk({ work_mode: "hybrid", work_mode_quote: "This role is remote" }).workMode === "unknown" && mk({ work_mode: "remote", work_mode_quote: "This role is remote" }).workMode === "remote");
  ok("support: a remote region must be named by its quote", mk({ remote_regions: [{ text: "Ireland", quote: "Based in London, UK" }] }).remote.restricted === false && mk({ remote_regions: [{ text: "Ireland", quote: "Hiring in Ireland" }] }).remote.countries.join() === "IE");
  ok("support: pay amounts must appear in the quote; a level must be said by its quote", mk({ salary: { stated: true, min: 50000, max: 60000, currency: "GBP", period: "year", quote: "Salary 55,000 to 65,000" } }).salary === null && mk({ salary: { stated: true, min: 55000, max: 65000, currency: "GBP", period: "year", quote: "Salary 55,000 to 65,000" } }).salary?.max === 65000 && mk({ level: "lead", level_quote: "Senior engineer" }).level === null && mk({ level: "senior", level_quote: "Senior engineer" }).level === "senior");
  ok("support: sponsorship polarity must match its quote (an 'offered' status on a refusal, or a refusal on an offer, is dropped)", mk({ sponsorship: [{ scope: "all", status: "offered", quote: "We do not offer visa sponsorship" }] }).sponsorship.length === 0 && mk({ sponsorship: [{ scope: "all", status: "not_offered", quote: "We do not offer visa sponsorship" }] }).sponsorship.length === 1 && mk({ sponsorship: [{ scope: "Germany", status: "not_offered", quote: "We do not offer visa sponsorship" }] }).sponsorship.length === 0);
  // remote and place
  const rem = (o: Partial<EX> = {}) => ad({ workMode: "remote", countries: ["IE"], ...o });
  ok("remote: NO stated hiring restriction -> unclear, even when the ad names a country (the job's country is not assumed to be the hiring country)", canTake(person({ authorised: ["IE"] }), rem()).status === "unclear" && canTake(person({ authorised: ["GB"] }), rem()).status === "unclear");
  ok("remote: stated hiring region + the person works there -> ok; a region the person cannot take with no sponsorship -> blocked", canTake(person({ authorised: ["IE"] }), rem({ remote: { restricted: true, countries: ["IE"], vague: false } })).status === "ok" && canTake(person({ authorised: ["GB"] }), rem({ remote: { restricted: true, countries: ["IE"], vague: false }, sponsorship: [sp("not_offered", "no sponsorship")] })).status === "blocked");
  const live = person({ current: "Dublin, Ireland", livingCountry: "IE", authorised: [], sponsorshipEverywhere: true });
  const irl = rem({ remote: { restricted: true, countries: ["IE"], vague: false }, sponsorship: [sp("not_offered", "no sponsorship")] });
  ok("place never overrides eligibility: Ireland named, no sponsorship, the person needs it -> Can you take it blocked AND place not met, even though they live in Ireland", canTake(live, irl).status === "blocked" && placeItem(live, irl)?.result === "not_met");
  ok("place remote with unclear eligibility -> unknown", placeItem(person({ current: "Leeds", authorised: ["GB"] }), rem())?.result === "unknown");
  ok("place keeps the country: Cambridge, UK is not Cambridge, US when both are known; the same country matches; an unnamed country is unknown", placeItem(person({ current: "Cambridge, UK" }), ad({ workMode: "onsite", places: ["Cambridge"], countries: ["US"] }))?.result === "not_met" && placeItem(person({ current: "Cambridge, UK" }), ad({ workMode: "onsite", places: ["Cambridge"], countries: ["GB"] }))?.result === "met" && placeItem(person({ current: "Cambridge, UK" }), ad({ workMode: "onsite", places: ["Cambridge"] }))?.result === "unknown" && placeItem(person({ current: "Cambridge" }), ad({ workMode: "onsite", places: ["Cambridge"], countries: ["US"] }))?.result === "met");
}

// ---------- round 2: what a span ESTABLISHES (its sentence), pay evidence, EU vs EEA, per-place countries ----------
{
  const ex = (ad: string, o: object) => normaliseExtraction({ countries: [], places: [], work_mode: "not_stated", work_mode_quote: "", remote_regions: [], salary: { stated: false }, level: "not_stated", level_quote: "", sponsorship: [], ...o }, ad).extracted;
  const spo = (ad: string, quote: string, status = "offered") => ex(ad, { sponsorship: [{ scope: "all", status, quote }] }).sponsorship;
  const T: [string, boolean][] = [
    ["offer: 'offer visa sponsorship' inside 'We do not offer visa sponsorship.' is DROPPED", spo("We do not offer visa sponsorship.", "offer visa sponsorship").length === 0],
    ["offer: a plain offer is kept", spo("We offer visa sponsorship for this role.", "offer visa sponsorship").length === 1],
    ["offer: negated before in the same sentence ('Unfortunately we cannot offer ...')", spo("Unfortunately we cannot offer visa sponsorship.", "offer visa sponsorship").length === 0],
    ["offer: limited after it ('...only for existing staff') is ambiguous -> dropped", spo("We offer visa sponsorship only for existing staff.", "offer visa sponsorship").length === 0],
    ["offer: a negation in ANOTHER sentence does not void it", spo("We do not relocate people. We offer visa sponsorship.", "offer visa sponsorship").length === 1],
    ["offer: the same words appearing once negated and once not -> dropped (every occurrence must be clean)", spo("We offer visa sponsorship. Elsewhere we do not offer visa sponsorship.", "offer visa sponsorship").length === 0],
    ["refusal: the full refusal is kept; a refusal that is itself negated ('It is not true that we do not ...') is dropped", spo("We do not offer visa sponsorship.", "do not offer visa sponsorship", "not_offered").length === 1 && spo("It is not true that we do not offer visa sponsorship.", "do not offer visa sponsorship", "not_offered").length === 0],
    ["mode: 'No remote work is available' is NOT remote", ex("No remote work is available.", { work_mode: "remote", work_mode_quote: "remote work is available" }).workMode === "unknown" && ex("No remote work is available.", { work_mode: "remote", work_mode_quote: "No remote work is available" }).workMode === "unknown"],
    ["mode: 'Remote work is not available' is NOT remote (negation after)", ex("Remote work is not available.", { work_mode: "remote", work_mode_quote: "Remote work" }).workMode === "unknown"],
    ["mode: 'This is a remote role.' is remote; 'Hybrid, not remote' keeps hybrid only if the quote is the hybrid part", ex("This is a remote role.", { work_mode: "remote", work_mode_quote: "a remote role" }).workMode === "remote" && ex("Hybrid working. Not remote.", { work_mode: "hybrid", work_mode_quote: "Hybrid working" }).workMode === "hybrid"],
    ["pay: 'USD 70,000 per year' given as GBP per month keeps the amounts but the currency AND the period are UNKNOWN", (() => { const r = ex("Salary is USD 70,000 per year.", { salary: { stated: true, min: 70000, max: 70000, currency: "GBP", period: "month", quote: "USD 70,000 per year" } }).salary; return !!r && r.currency === null && r.period === "unknown" && r.min === 70000; })()],
    ["pay: the currency and period the quote shows are kept", (() => { const r = ex("Pay: £55,000 per annum.", { salary: { stated: true, min: 55000, max: 55000, currency: "GBP", period: "year", quote: "£55,000 per annum" } }).salary; return r?.currency === "GBP" && r.period === "year"; })()],
    ["pay: no currency shown at all (' 70,000 per year') -> currency unknown, never defaulted; no period shown -> period unknown", (() => { const a = ex("Pay 70,000 per year.", { salary: { stated: true, min: 70000, max: 70000, currency: "GBP", period: "year", quote: "70,000 per year" } }).salary, b = ex("Pay £70,000.", { salary: { stated: true, min: 70000, max: 70000, currency: "GBP", period: "year", quote: "£70,000" } }).salary; return a?.currency === null && a.period === "year" && b?.currency === "GBP" && b.period === "unknown"; })()],
    ["pay: a currency shown only as a name or ISO code counts ('70,000 euros a year', 'CHF 90,000 p.a.')", (() => { const a = ex("70,000 euros a year", { salary: { stated: true, min: 70000, max: 70000, currency: "EUR", period: "year", quote: "70,000 euros a year" } }).salary, b = ex("CHF 90,000 p.a.", { salary: { stated: true, min: 90000, max: 90000, currency: "CHF", period: "year", quote: "CHF 90,000 p.a." } }).salary; return a?.currency === "EUR" && a.period === "year" && b?.currency === "CHF" && b.period === "year"; })()],
    ["region: 'limited to the EU' is the 27 EU members; an extracted 'EEA' region is NOT supported by an EU-only quote", (() => { const t = "Remote hiring is limited to the EU."; const eu = ex(t, { work_mode: "remote", work_mode_quote: t, remote_regions: [{ text: "EU", quote: t }] }), eea = ex(t, { work_mode: "remote", work_mode_quote: t, remote_regions: [{ text: "EEA", quote: t }] }); return eu.remote.countries.length === 27 && !eu.remote.countries.includes("NO") && !eea.remote.restricted && !eea.remote.countries.includes("NO"); })()],
    ["region: a quote that says EEA supports EEA (30 countries, Norway included)", (() => { const t = "Hiring across the EEA."; return ex(t, { work_mode: "remote", work_mode_quote: "Hiring across the EEA", remote_regions: [{ text: "EEA", quote: "Hiring across the EEA" }] }).remote.countries.includes("NO"); })()],
    ["end to end: a Norway-only person is not authorised by 'limited to the EU'", (() => { const t = "Remote hiring is limited to the EU."; return canTake(person({ authorised: ["NO"] }), ex(t, { work_mode: "remote", work_mode_quote: t, remote_regions: [{ text: "EEA", quote: t }] })).status === "unclear"; })()],
  ];
  for (const [name, pass] of T) ok(`quotes: ${name}`, pass);
  // the owner's end-to-end repro: a refusal that someone needs sponsorship for is BLOCKED, never "Yes"
  const AD3 = "Hybrid role in the UK. We do not offer visa sponsorship.";
  const e3 = ex(AD3, { countries: [{ name: "United Kingdom", quote: "Hybrid role in the UK" }], work_mode: "hybrid", work_mode_quote: "Hybrid role", sponsorship: [{ scope: "all", status: "offered", quote: "offer visa sponsorship" }, { scope: "all", status: "not_offered", quote: "do not offer visa sponsorship" }] });
  ok("quotes: end to end: the wrongly 'offered' quote is dropped, the real refusal stands -> a person who needs sponsorship in the UK is BLOCKED", canTake(person({ sponsorshipEverywhere: true }), e3).status === "blocked");
  // per-place countries
  const multi = ad({ workMode: "onsite", countries: ["US", "GB"], places: ["Cambridge, United States", "London, United Kingdom"] });
  ok("place: a multi-location ad keeps each city with ITS country: Cambridge, UK is NOT met by 'Cambridge, United States' + 'London, United Kingdom'", placeItem(person({ current: "Cambridge, United Kingdom" }), multi)?.result === "not_met");
  ok("place: ...while London, UK and Cambridge, US each match their own pair", placeItem(person({ current: "London, UK" }), multi)?.result === "met" && placeItem(person({ current: "Cambridge, US" }), multi)?.result === "met");
  ok("place: a place with no country of its own in a multi-place ad is unknown for a person whose place has a country; a lone place takes the ad's country", placeItem(person({ current: "Cambridge, UK" }), ad({ workMode: "onsite", countries: ["GB", "US"], places: ["Cambridge", "London, United Kingdom"] }))?.result === "unknown" && placeItem(person({ current: "Cambridge, UK" }), ad({ workMode: "onsite", countries: ["GB"], places: ["Cambridge"] }))?.result === "met");
  ok("place: normalising pairs a place with the country its quote names ('Cambridge' + quote 'Cambridge, United States')", (() => { const t = "Offices: Cambridge, United States and London, United Kingdom."; const r = ex(t, { countries: [{ name: "United States", quote: "Cambridge, United States" }, { name: "United Kingdom", quote: "London, United Kingdom" }], places: [{ text: "Cambridge", quote: "Cambridge, United States" }, { text: "London", quote: "London, United Kingdom" }], work_mode: "on_site", work_mode_quote: "Offices" }); return r.places.join("|") === "Cambridge, United States|London, United Kingdom"; })());
}

console.log(failures === 0 ? "\nall scoring tests passed" : `\n${failures} scoring test(s) FAILED`);
process.exit(failures === 0 ? 0 : 1);
