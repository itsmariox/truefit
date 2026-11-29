// The three scores of a job, computed by CODE (pure functions, no files, no model). The Analyst only EXTRACTS what the ad says (with a quote for each fact) and rates the requirements;
// everything below decides from those facts and the person's own rules.
//
//   Skills fit      0-100 % from the rated requirements, or "unknown" (null) when nothing was rated.
//                   FORMULA: weight of a requirement = 3 (must) or 1 (nice); credit = 1 (strong), 0.6 (moderate), 0.25 (weak), 0 (missing).
//                   percent = round(100 x sum(weight x credit) / sum(weight)), rounded ONCE at the end, AFTER the code's evidence-quote downgrades.
//   Can you take it ok | unclear | blocked, from where the person may work without sponsorship against the job's countries and what the ad says about sponsorship.
//   Job match       per preference (pay, work mode, place, level) met | not met | unknown with a reason, shown as counts: "2 met · 1 not met · 1 unknown". Unset preferences are left out.
//
// An ad fact whose quote cannot be found in the text that was sent to the model is dropped (that field is "unknown"): see `normaliseExtraction`.
import { EU_EEA_CODES, EU_MEMBERS, authorisedIn, countryName, expandCountries, fold, isCountryCode, isCurrencyCode, mentionsCountry, resolveCountry, EU_EEA } from "./profile-countries.ts";
import { LEVELS } from "./profile.ts";
import type { Profile } from "./profile.ts";

export const SCORES_VERSION = 2;

// ---------- what the ad says, after the checks ----------
export type WorkMode = "remote" | "hybrid" | "onsite" | "unknown";
export type Period = "year" | "month" | "week" | "day" | "hour" | "unknown";
export type SponsorshipStatement = { scope: string[] | "all"; status: "offered" | "not_offered" | "must_have_right"; quote: string };
export type Extracted = {
  countries: string[];                                  // ISO codes of the countries the job is in (definite only)
  places: string[];                                     // cities or regions as the ad words them
  workMode: WorkMode;
  remote: { restricted: boolean; countries: string[]; vague: boolean }; // who a remote job hires: named countries (EU expanded to its 27 members), or only a wide region such as EMEA (vague)
  salary: { min: number | null; max: number | null; currency: string | null; period: Period; quote: string } | null;
  level: string | null;                                 // one of LEVELS
  sponsorship: SponsorshipStatement[];
};
export const emptyExtracted = (): Extracted => ({ countries: [], places: [], workMode: "unknown", remote: { restricted: false, countries: [], vague: false }, salary: null, level: null, sponsorship: [] });

// A quote must be a VERBATIM, CONTIGUOUS span of the ad text that was sent (only runs of whitespace are made equal, and case is ignored). No "..." stitching of separate pieces, no fuzzy matching:
// "sponsorship is available" never passes against "is not available", and "We do ... visa sponsorship." never passes against "We do not offer visa sponsorship.".
const ws = (t: string) => t.replace(/\s+/g, " ").trim().toLowerCase();
export function quoteInAd(ad: string, quote: unknown): boolean {
  const q = ws(String(quote ?? "")); return q.length >= 3 && !/…|\.\.\./.test(q) && ws(ad).includes(q);
}
// ...and it must ESTABLISH the field it is given for (a quote about the UK does not support an extracted Ireland).
const words = (t: string) => ` ${fold(t).replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ")} `;
const has = (quote: string, value: string) => { const v = words(value).trim(); return v.length >= 2 && words(quote).includes(` ${v} `); };
const MODE_WORDS: Record<string, RegExp> = { remote: /\b(remote|work from home|wfh|home[- ]?based|fully distributed|anywhere)\b/i, hybrid: /\bhybrid\b/i, on_site: /\b(on[- ]?site|in[- ]?office|office[- ]?based|in[- ]?person|on location)\b/i };
const LEVEL_WORDS: Record<string, RegExp> = { entry: /\b(entry|graduate|intern|internship|trainee|apprentice\w*)\b/i, junior: /\b(junior|jr)\b/i, mid: /\b(mid|intermediate|mid[- ]level)\b/i, senior: /\b(senior|sr)\b/i, lead: /\b(lead|principal|staff|head)\b/i, executive: /\b(executive|director|vp|vice president|chief|c[- ]level)\b/i };
const SPONSOR_WORDS = /\b(sponsor\w*|visas?|right to work|work permits?|work authori[sz]ation|eligib\w*|citizen\w*|clearance|immigration|authori[sz]ed to work|legally)\b/i;
const NEGATIVE = /\b(no|not|unable|cannot|can't|cant|don't|dont|do not|does not|doesn't|won't|without|unfortunately|unavailable|never)\b|n't\b/i;
const RIGHT = /\b(right to work|work authori[sz]ation|authori[sz]ed to work|eligible to work|legally|permit|citizen\w*|clearance|already)\b/i;
// every amount the quote shows, as plain numbers ("£55,000", "55k", "4.5k", "1.2m")
const amounts = (q: string): number[] => [...q.matchAll(/(\d[\d,]*(?:\.\d+)?)\s*(k|m)?\b/gi)].map((m) => Number(m[1].replace(/,/g, "")) * (m[2]?.toLowerCase() === "k" ? 1000 : m[2]?.toLowerCase() === "m" ? 1_000_000 : 1));

// Regions an ad can name. EU means exactly the 27 members (NOT the profile picker's "EU/EEA" alias); EEA adds Iceland, Liechtenstein and Norway.
const VAGUE = /^(europe|european|europe based|emea|apac|latam|mena|asia|africa|north america|south america|americas|worldwide|global|anywhere|international|nordics|scandinavia|benelux|dach|gcc|middle east|oceania)$/;
export type Region = { codes: string[] } | { vague: true } | null;
export function jobRegion(text: string): Region {
  const raw = String(text ?? "").trim(); if (!raw) return null;
  const f = fold(raw).replace(/-/g, " ").replace(/\s+/g, " ");
  if (/^(eu|e u|european union)$/.test(f)) return { codes: [...EU_MEMBERS] };
  if (/^(eea|european economic area|eu ?\/ ?eea|eu eea|eu or eea|eu and eea)$/.test(f)) return { codes: [...EU_EEA_CODES] };
  if (VAGUE.test(f)) return { vague: true };
  const tryOne = (t: string): string | null => { const c = resolveCountry(t); return c && c !== EU_EEA && isCountryCode(c) ? c : null; };
  const whole = tryOne(raw); if (whole) return { codes: [whole] };
  const last = raw.split(",").pop()?.trim(); // "Berlin, Germany" names its country last
  if (last && last !== raw) { const lf = fold(last); if (/^(eu|european union)$/.test(lf)) return { codes: [...EU_MEMBERS] }; const c = tryOne(last); if (c) return { codes: [c] }; if (VAGUE.test(lf)) return { vague: true }; }
  return null;
}

const num = (x: unknown): number | null => (typeof x === "number" && Number.isFinite(x) && x > 0 ? x : null);
// The Analyst's raw answer -> checked facts. Every fact needs a quote that really is in `sentAd` (the text that was actually sent to the model); one that is not is dropped.
export function normaliseExtraction(raw: any, sentAd: string): { extracted: Extracted; notes: string[] } {
  const e = emptyExtracted(), notes: string[] = [], ok = (q: unknown) => quoteInAd(sentAd, q);
  const drop = (what: string, why = "the quote is not a verbatim part of the ad") => notes.push(`${what}: ${why}, so it is treated as unknown`);
  const x = raw && typeof raw === "object" ? raw : {};
  const names = (v: unknown) => String(v ?? "").slice(0, 40);
  // a quote must establish the country (or region) it supports: it has to name it
  const names0 = (quote: string, text: string, codes: string[]) => (codes.length === 1 ? mentionsCountry(quote, codes[0]) || has(quote, text) : has(quote, text) || (/^(eu|european union|eea|european economic area|eu\/eea)$/i.test(text.trim()) && /\b(eu|european union|eea|european economic area)\b/i.test(quote)));
  for (const c of Array.isArray(x.countries) ? x.countries : []) {
    if (!ok(c?.quote)) { drop(`country "${names(c?.name)}"`); continue; }
    const r = jobRegion(String(c?.name ?? ""));
    if (r && "codes" in r) { if (names0(String(c.quote), String(c.name), r.codes)) e.countries.push(...r.codes); else drop(`country "${names(c?.name)}"`, "the quote does not name that country"); }
    else notes.push(`country "${names(c?.name)}" is too wide or not recognised, so it is treated as unknown`);
  }
  e.countries = [...new Set(e.countries)];
  for (const p of Array.isArray(x.places) ? x.places : []) { const t = String(p?.text ?? "").trim().slice(0, 80); if (!t) continue; if (!ok(p?.quote)) { drop(`place "${t}"`); continue; } if (!has(String(p.quote), t)) { drop(`place "${t}"`, "the quote does not name that place"); continue; } e.places.push(t); }
  const modeRaw = String(x.work_mode ?? "");
  if (["remote", "hybrid", "on_site"].includes(modeRaw)) { if (!ok(x.work_mode_quote)) drop("work mode"); else if (!MODE_WORDS[modeRaw].test(String(x.work_mode_quote))) drop("work mode", "the quote does not say that"); else e.workMode = modeRaw === "on_site" ? "onsite" : (modeRaw as WorkMode); }
  for (const r of Array.isArray(x.remote_regions) ? x.remote_regions : []) {
    if (!ok(r?.quote)) { drop(`remote region "${names(r?.text)}"`); continue; }
    const reg = jobRegion(String(r?.text ?? ""));
    if (reg && "codes" in reg) { if (names0(String(r.quote), String(r.text), reg.codes)) { e.remote.restricted = true; e.remote.countries.push(...reg.codes); } else drop(`remote region "${names(r?.text)}"`, "the quote does not name that region"); }
    else e.remote.vague = true;
  }
  e.remote.countries = [...new Set(e.remote.countries)];
  const s = x.salary;
  if (s && s.stated === true) {
    const min = num(s.min), max = num(s.max), cur = String(s.currency ?? "").toUpperCase(), period = ["year", "month", "week", "day", "hour"].includes(s.period) ? (s.period as Period) : "unknown";
    const shown = amounts(String(s.quote ?? ""));
    if (!ok(s.quote)) drop("pay");
    else if (min === null && max === null) notes.push("pay: no amount was given, so it is treated as unknown");
    else if (min !== null && max !== null && min > max) notes.push("pay: the range is back to front, so it is treated as unknown");
    else if (![min, max].every((v) => v === null || shown.some((a) => Math.abs(a - v) < 0.5))) drop("pay", "the quote does not show those amounts");
    else e.salary = { min, max, currency: isCurrencyCode(cur) ? cur : null, period, quote: String(s.quote).slice(0, 200) };
  }
  if ((LEVELS as readonly string[]).includes(x.level)) { if (!ok(x.level_quote)) drop("level"); else if (!LEVEL_WORDS[x.level].test(String(x.level_quote))) drop("level", "the quote does not say that level"); else e.level = x.level; }
  for (const st of Array.isArray(x.sponsorship) ? x.sponsorship : []) {
    if (!["offered", "not_offered", "must_have_right"].includes(st?.status)) continue;
    const q = String(st?.quote ?? "");
    if (!ok(q)) { drop("sponsorship"); continue; }
    if (!SPONSOR_WORDS.test(q)) { drop("sponsorship", "the quote is not about sponsorship or the right to work"); continue; }
    if (st.status === "offered" && NEGATIVE.test(q)) { drop("sponsorship", "the quote reads as a refusal, not an offer"); continue; }
    if (st.status === "not_offered" && !NEGATIVE.test(q)) { drop("sponsorship", "the quote does not refuse sponsorship"); continue; }
    if (st.status === "must_have_right" && !RIGHT.test(q)) { drop("sponsorship", "the quote does not ask for an existing right to work"); continue; }
    const scopeText = String(st?.scope ?? "all").trim();
    let scope: string[] | "all" = "all";
    if (scopeText && !/^(all|any|everywhere|none|)$/i.test(scopeText)) {
      const reg = jobRegion(scopeText);
      if (!(reg && "codes" in reg)) { notes.push("a sponsorship statement for a place we could not tell was left out"); continue; }
      if (!names0(q, scopeText, reg.codes)) { drop("sponsorship", "the quote does not name the country it is given for"); continue; }
      scope = reg.codes;
    }
    e.sponsorship.push({ scope, status: st.status, quote: q.slice(0, 240) });
  }
  return { extracted: e, notes };
}

// ---------- the person's own rules ----------
export type PersonRules = {
  salaryFloor: { amount: number; currency: string } | null; workModes: string[]; current: string; targets: string[]; levels: string[];
  authorised: string[]; sponsorshipEverywhere: boolean; livingCountry: string | null;
};
export function personRules(p: Pick<Profile, "rules" | "identity">): PersonRules {
  const r = p.rules, living = resolveCountry(p.identity?.country ?? "");
  return { salaryFloor: r.salaryFloor ?? null, workModes: [...(r.location?.workModes ?? [])], current: r.location?.current ?? "", targets: [...(r.location?.targets ?? [])], levels: [...(r.seniority?.levels ?? [])],
    authorised: [...(r.workAuthorisedCountries ?? [])], sponsorshipEverywhere: r.sponsorshipEverywhere === true, livingCountry: living && living !== EU_EEA ? living : null };
}

// ---------- Skills fit ----------
const WEIGHT: Record<string, number> = { must: 3, nice: 1 }, CREDIT: Record<string, number> = { strong: 1, moderate: 0.6, weak: 0.25, missing: 0 };
export function skillsFit(requirements: unknown): { percent: number | null; rated: number } {
  let got = 0, total = 0, rated = 0;
  for (const r of Array.isArray(requirements) ? requirements : []) {
    const w = WEIGHT[r?.priority], c = CREDIT[r?.rating]; if (w === undefined || c === undefined) continue;
    got += w * c; total += w; rated++;
  }
  return { percent: total > 0 ? Math.round((100 * got) / total) : null, rated };
}

// ---------- Can you take it ----------
export type Take = { status: "ok" | "unclear" | "blocked"; reason: string; quotes: string[]; countries: string[] };
const names = (codes: string[]) => codes.map(countryName).join(", ");
const shortList = (codes: string[]) => (codes.length > 6 ? `${codes.slice(0, 6).map(countryName).join(", ")} and ${codes.length - 6} more` : names(codes));

// The countries a job can be done from: a remote job's named hiring countries, else the countries the ad states. null = not known (unclear).
export function jobCountries(e: Extracted): { codes: string[] } | { unknown: string } {
  if (e.workMode === "remote") {
    // A remote job is open where the ad says it hires, and ONLY there: the country of the company or of a named city is not assumed to be the hiring country.
    if (e.remote.restricted && e.remote.countries.length) return { codes: e.remote.countries };
    if (e.remote.vague) return { unknown: "The ad says remote for a wide region, such as Europe or EMEA, without naming countries." };
    return { unknown: "The ad says remote but not which countries it hires in." };
  }
  if (e.countries.length) return { codes: e.countries };
  return { unknown: "The ad doesn't say which country the job is in." };
}
export function canTake(r: PersonRules, e: Extracted): Take {
  const j = jobCountries(e);
  if ("unknown" in j) return { status: "unclear", reason: j.unknown, quotes: [], countries: [] };
  const codes = j.codes, inList = r.sponsorshipEverywhere ? [] : codes.filter((c) => authorisedIn(r.authorised, c));
  if (inList.length) return { status: "ok", reason: inList.length === codes.length ? `You can work in ${shortList(codes)} without sponsorship.` : `You can work in ${shortList(inList)} without sponsorship, and the job covers it.`, quotes: [], countries: inList };
  // Not authorised anywhere the job covers: what does the ad say about sponsorship, for each country?
  const rest = codes;
  const per = rest.map((c) => {
    const st = e.sponsorship.filter((s) => s.scope === "all" || s.scope.includes(c));
    const yes = st.filter((s) => s.status === "offered"), no = st.filter((s) => s.status !== "offered");
    return { c, kind: yes.length && no.length ? "conflict" : yes.length ? "offered" : no.length ? "refused" : "silent", yes, no } as const;
  });
  const offered = per.filter((p) => p.kind === "offered");
  if (offered.length) { const cs = offered.map((p) => p.c); return { status: "ok", reason: `You would need sponsorship in ${shortList(cs)}, and the ad says it offers it.`, quotes: [...new Set(offered.flatMap((p) => p.yes.map((s) => s.quote)))].slice(0, 2), countries: cs }; }
  const conflict = per.find((p) => p.kind === "conflict");
  if (conflict) return { status: "unclear", reason: "The ad says two different things about sponsorship. Check the wording.", quotes: [...new Set([...conflict.yes, ...conflict.no].map((s) => s.quote))].slice(0, 4), countries: [] };
  if (per.some((p) => p.kind === "silent")) return { status: "unclear", reason: `You would need sponsorship in ${shortList(rest)}, and the ad doesn't say whether it offers it.`, quotes: [], countries: [] };
  const no = per.flatMap((p) => p.no);
  const must = no.some((s) => s.status === "must_have_right");
  return { status: "blocked", reason: must ? `The ad says you must already have the right to work there, and you would need sponsorship in ${shortList(rest)}.` : `You would need sponsorship in ${shortList(rest)}, and the ad says it doesn't offer it.`, quotes: [...new Set(no.map((s) => s.quote))].slice(0, 2), countries: [] };
}

// ---------- Job match ----------
export type MatchItem = { key: "pay" | "workMode" | "place" | "level"; result: "met" | "not_met" | "unknown"; reason: string };
export type Match = { items: MatchItem[]; met: number; notMet: number; unknown: number; summary: string };
export const matchSummary = (m: { met: number; notMet: number; unknown: number }): string => {
  const parts = [m.met && `${m.met} met`, m.notMet && `${m.notMet} not met`, m.unknown && `${m.unknown} unknown`].filter(Boolean);
  return parts.length ? parts.join(" · ") : "unknown";
};
const money = (n: number, cur: string) => { try { return new Intl.NumberFormat("en-GB", { style: "currency", currency: cur, maximumFractionDigits: 0 }).format(n); } catch { return `${Math.round(n)} ${cur}`; } };
const PER = { year: "a year", month: "a month", week: "a week", day: "a day", hour: "an hour", unknown: "" } as const;
const YEARLY: Partial<Record<Period, number>> = { year: 1, month: 12, week: 52 };

function payItem(r: PersonRules, e: Extracted): MatchItem | null {
  const f = r.salaryFloor; if (!f) return null;
  const s = e.salary;
  if (!s) return { key: "pay", result: "unknown", reason: "The ad doesn't state the pay." };
  const stated = s.min !== null && s.max !== null && s.min !== s.max ? `${money(s.min, s.currency ?? f.currency)} to ${money(s.max, s.currency ?? f.currency)}` : money((s.max ?? s.min)!, s.currency ?? f.currency);
  const said = `${s.currency ? stated : [s.min, s.max].filter((x) => x !== null).join(" to ")} ${PER[s.period]}`.trim();
  if (!s.currency) return { key: "pay", result: "unknown", reason: `The ad's pay (${said}) has no clear currency.` };
  if (s.currency !== f.currency) return { key: "pay", result: "unknown", reason: `Different currency: the ad says ${said}, your floor is in ${f.currency}.` };
  const k = YEARLY[s.period];
  if (k === undefined) return { key: "pay", result: "unknown", reason: s.period === "unknown" ? `The ad says ${said} but not whether that is per year or per month.` : `The ad says ${said}, which can't be compared with a yearly floor without guessing the hours.` };
  const floor = money(f.amount, f.currency), min = s.min === null ? null : s.min * k, max = s.max === null ? null : s.max * k;
  const yearly = k === 1 ? "" : ` (about ${[min, max].filter((x) => x !== null).map((x) => money(x!, f.currency)).join(" to ")} a year)`;
  if (min !== null && max !== null) {
    if (max >= f.amount) return { key: "pay", result: "met", reason: `The ad says ${said}${yearly}. ${min < f.amount ? `The range starts below your floor of ${floor}, but its top meets it.` : `It meets your floor of ${floor}.`}` };
    return { key: "pay", result: "not_met", reason: `The ad says ${said}${yearly}, below your floor of ${floor}.` };
  }
  if (min !== null) return min >= f.amount ? { key: "pay", result: "met", reason: `The ad says from ${said}${yearly}, which meets your floor of ${floor}.` } : { key: "pay", result: "unknown", reason: `The ad says from ${said}${yearly}, which doesn't show where the pay tops out.` };
  return max! < f.amount ? { key: "pay", result: "not_met", reason: `The ad says up to ${said}${yearly}, below your floor of ${floor}.` } : { key: "pay", result: "unknown", reason: `The ad says up to ${said}${yearly}, which doesn't show where the pay starts.` };
}

function modeItem(r: PersonRules, e: Extracted): MatchItem | null {
  if (!r.workModes.length) return null;
  const word = { remote: "remote", hybrid: "hybrid", onsite: "on-site" } as const;
  if (e.workMode === "unknown") return { key: "workMode", result: "unknown", reason: "The ad doesn't say whether the work is remote, hybrid or on-site." };
  const yes = r.workModes.includes(e.workMode);
  return { key: "workMode", result: yes ? "met" : "not_met", reason: `The job is ${word[e.workMode]}${yes ? ", which you accept." : `; you accept ${r.workModes.map((m) => word[m as keyof typeof word] ?? m).join(" or ")}.`}` };
}

const comps = (t: string) => t.split(/[,;/]/).map((x) => fold(x)).filter((x) => x.length >= 2);
const hasWord = (hay: string, needle: string) => needle.length >= 3 && (` ${hay} `.includes(` ${needle} `) || ` ${needle} `.includes(` ${hay} `));
const countryOf = (t: string): string[] | null => { const c = jobRegion(t); return c && "codes" in c ? c.codes : null; };
export function placeItem(r: PersonRules, e: Extracted): MatchItem | null {
  const entries = [r.current, ...r.targets].map((t) => t.trim()).filter(Boolean);
  if (!entries.length) return null;
  // A remote job: it is a match for place only where the person can actually take it, so the answer follows "Can you take it" (the hiring countries and the sponsorship rule): living in a country named by the ad
  // does not make a job there a match when the person needs sponsorship the ad refuses.
  if (e.workMode === "remote") {
    const t = canTake(r, e);
    return t.status === "ok" ? { key: "place", result: "met", reason: `It is remote and open to you${t.countries.length ? ` (${shortList(t.countries)})` : ""}.` }
      : t.status === "blocked" ? { key: "place", result: "not_met", reason: `It is remote, but you can't take it: ${t.reason}` } : { key: "place", result: "unknown", reason: `It is remote, and it isn't clear that you can take it: ${t.reason}` };
  }
  // On-site or hybrid. Each of the person's entries is a bare country ("Germany", "UK") or a place ("Leeds, UK"). A place is compared by its city or region words AND keeps its country: Cambridge in the US is not Cambridge in the UK
  // when both countries are known. A country entry is compared with the job's countries.
  const countryEntries = new Set<string>(), placeEntries: { words: string[]; countries: string[] }[] = [];
  entries.forEach((t, i) => {
    const cs = comps(t), asCountry = cs.length === 1 ? countryOf(t) : null;
    if (asCountry) { asCountry.forEach((x) => countryEntries.add(x)); return; }
    const own = cs.flatMap((c) => countryOf(c) ?? []), words = cs.filter((c) => !countryOf(c));
    placeEntries.push({ words, countries: own.length ? own : i === 0 && r.livingCountry ? [r.livingCountry] : [] });
  });
  const cities = e.places.flatMap(comps).filter((x) => !countryOf(x));
  const shown = [...e.places, ...e.countries.map(countryName)].filter(Boolean).slice(0, 3).join(", ");
  if (!cities.length && !e.countries.length) return { key: "place", result: "unknown", reason: "The ad doesn't say where the job is." };
  const inCountry = e.countries.filter((c) => countryEntries.has(c));
  if (inCountry.length) return { key: "place", result: "met", reason: `The job is in ${shown || names(inCountry)}, a country you listed.` };
  let unsure = false;
  for (const c of cities) for (const p of placeEntries) {
    if (!p.words.some((x) => hasWord(c, x))) continue;
    if (!p.countries.length || !e.countries.length) { if (p.countries.length && !e.countries.length) { unsure = true; continue; } return { key: "place", result: "met", reason: `The job is in ${shown}, a place you listed.` }; }
    if (p.countries.some((x) => e.countries.includes(x))) return { key: "place", result: "met", reason: `The job is in ${shown}, a place you listed.` };
  }
  if (unsure) return { key: "place", result: "unknown", reason: `The ad names ${shown} but not the country, and you listed a place with the same name in a country.` };
  if (!cities.length && placeEntries.some((p) => p.words.length)) return { key: "place", result: "unknown", reason: `The ad names only the country (${shown}), and you listed towns or cities.` };
  return { key: "place", result: "not_met", reason: `The job is in ${shown}, which is not one of your places.` };
}

function levelItem(r: PersonRules, e: Extracted): MatchItem | null {
  if (!r.levels.length) return null;
  if (!e.level) return { key: "level", result: "unknown", reason: "The ad doesn't state a level." };
  return r.levels.includes(e.level) ? { key: "level", result: "met", reason: `The level is ${e.level}, one you'd take.` } : { key: "level", result: "not_met", reason: `The level is ${e.level}; you'd take ${r.levels.join(", ")}.` };
}

export function jobMatch(r: PersonRules, e: Extracted): Match {
  const items = [payItem(r, e), modeItem(r, e), placeItem(r, e), levelItem(r, e)].filter((x): x is MatchItem => x !== null);
  const count = (k: MatchItem["result"]) => items.filter((i) => i.result === k).length, m = { met: count("met"), notMet: count("not_met"), unknown: count("unknown") };
  return { items, ...m, summary: matchSummary(m) };
}

// ---------- everything together (saved in analysis.json as `scores`) ----------
export type Scores = { version: number; fit: { percent: number | null; rated: number }; take: Take; match: Match };
export function scoreJob(r: PersonRules, e: Extracted, requirements: unknown): Scores {
  return { version: SCORES_VERSION, fit: skillsFit(requirements), take: canTake(r, e), match: jobMatch(r, e) };
}
