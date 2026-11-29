// Countries and currencies for the profile (no files, no network, pure functions; the app's forms import this file too).
// Countries are ISO 3166-1 alpha-2 codes, plus ONE group token, "EU/EEA" (the 27 EU members plus Iceland, Liechtenstein and Norway), because that is how people think about
// working rights and how a CV line reads. Switzerland is NOT in the group (it has its own agreement). `expandCountries` turns the token into member codes for code that compares
// a job's country with the list (the `jobs` work). Names come from the platform's ICU data (Intl.DisplayNames), so there is no table of names to keep up to date.
export const EU_EEA = "EU/EEA";
export const EU_MEMBERS = ["AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR", "HU", "IE", "IT", "LV", "LT", "LU", "MT", "NL", "PL", "PT", "RO", "SK", "SI", "ES", "SE"] as const;
export const EEA_EXTRA = ["IS", "LI", "NO"] as const;
export const EU_EEA_CODES: readonly string[] = [...EU_MEMBERS, ...EEA_EXTRA];

const CODES = ("AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW").split(" ");
// The main language each country writes its own name in (for "España", "Deutschland", "日本"). Countries not listed here have only their English name.
const NATIVE: Record<string, string> = {
  AD: "ca", AE: "ar", AF: "fa", AL: "sq", AM: "hy", AR: "es", AT: "de", AZ: "az", BA: "bs", BD: "bn", BE: "nl", BG: "bg", BH: "ar", BO: "es", BR: "pt", BY: "be", CH: "de", CL: "es", CN: "zh", CO: "es", CR: "es", CU: "es", CY: "el", CZ: "cs", DE: "de", DK: "da", DO: "es", DZ: "ar", EC: "es", EE: "et", EG: "ar", ES: "es", FI: "fi", FR: "fr", GE: "ka", GR: "el", GT: "es", HK: "zh", HN: "es", HR: "hr", HU: "hu", ID: "id", IL: "he", IN: "hi", IQ: "ar", IR: "fa", IS: "is", IT: "it", JO: "ar", JP: "ja", KG: "ky", KH: "km", KR: "ko", KW: "ar", KZ: "kk", LB: "ar", LK: "si", LT: "lt", LU: "fr", LV: "lv", LY: "ar", MA: "ar", MC: "fr", MD: "ro", ME: "sr-Latn", MK: "mk", MM: "my", MN: "mn", MT: "mt", MX: "es", MY: "ms", NI: "es", NL: "nl", NO: "nb", NP: "ne", OM: "ar", PA: "es", PE: "es", PK: "ur", PL: "pl", PT: "pt", PY: "es", QA: "ar", RO: "ro", RS: "sr-Latn", RU: "ru", SA: "ar", SE: "sv", SI: "sl", SK: "sk", SV: "es", SY: "ar", TH: "th", TJ: "tg", TM: "tk", TN: "ar", TR: "tr", TW: "zh", UA: "uk", UY: "es", UZ: "uz", VE: "es", VN: "vi",
};
// Short names people actually type, and names ICU spells in a longer way than people say them.
const SHORT: Record<string, string> = { GB: "United Kingdom", US: "United States", HK: "Hong Kong", MO: "Macao", PS: "Palestine", CD: "DR Congo", CG: "Congo", CZ: "Czechia", TR: "Türkiye", KP: "North Korea", KR: "South Korea", RU: "Russia", SY: "Syria", VE: "Venezuela", BO: "Bolivia", TZ: "Tanzania", VN: "Vietnam", LA: "Laos", MD: "Moldova", IR: "Iran", BN: "Brunei", FM: "Micronesia", VA: "Vatican City", SZ: "Eswatini", CV: "Cape Verde", CI: "Côte d'Ivoire", TL: "Timor-Leste", MK: "North Macedonia", FK: "Falkland Islands" };
const ALIASES: Record<string, string[]> = {
  GB: ["uk", "u.k.", "great britain", "britain", "england", "scotland", "wales", "northern ireland", "gb", "gbr"], US: ["usa", "u.s.", "u.s.a.", "america", "united states of america", "us", "usa"], NL: ["holland", "the netherlands"], TR: ["turkey"], CI: ["ivory coast"], AE: ["uae", "emirates"], CZ: ["czech republic"], KR: ["korea"], MM: ["burma"], SZ: ["swaziland"], MK: ["macedonia"], CV: ["cabo verde"], RU: ["russian federation"], CD: ["congo kinshasa", "democratic republic of the congo"], CG: ["congo brazzaville", "republic of the congo"], VA: ["holy see"], TL: ["east timor"],
};
export type Country = { code: string; name: string; native?: string };

const en = new Intl.DisplayNames(["en"], { type: "region" });
const natives = new Map<string, Intl.DisplayNames>();
const nativeOf = (code: string): string | undefined => {
  const lang = NATIVE[code]; if (!lang) return undefined;
  let dn = natives.get(lang); if (!dn) { dn = new Intl.DisplayNames([lang], { type: "region" }); natives.set(lang, dn); }
  try { const n = dn.of(code); return n && n !== code ? n : undefined; } catch { return undefined; }
};
export const COUNTRIES: readonly Country[] = CODES.map((code) => {
  const name = SHORT[code] ?? ((): string => { try { return en.of(code) ?? code; } catch { return code; } })(), native = nativeOf(code);
  return native && fold(native) !== fold(name) ? { code, name, native } : { code, name };
});
const BY_CODE = new Map(COUNTRIES.map((c) => [c.code, c]));

export function fold(s: string): string { return s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/['’`.]/g, "").replace(/\s+/g, " ").trim(); }
export const isCountryCode = (x: unknown): x is string => typeof x === "string" && (x === EU_EEA || BY_CODE.has(x));
// English name of a code or of the group token. Unknown input comes back unchanged.
export const countryName = (code: string): string => (code === EU_EEA ? EU_EEA : BY_CODE.get(code)?.name ?? code);
// Member codes of a list, the group token expanded, no repeats, in a stable order.
export const expandCountries = (list: readonly string[]): string[] => [...new Set(list.flatMap((c) => (c === EU_EEA ? EU_EEA_CODES : [c])))].sort();
// Does this list let the person work in `code` (a country code) without sponsorship?
export const authorisedIn = (list: readonly string[], code: string): boolean => list.includes(code) || (list.includes(EU_EEA) && EU_EEA_CODES.includes(code));

// Every name a country answers to, folded (no accents, lower case).
const NAMES: { code: string; keys: string[] }[] = [
  ...COUNTRIES.map((c) => ({ code: c.code, keys: [fold(c.name), ...(c.native ? [fold(c.native)] : []), ...(ALIASES[c.code] ?? []).map(fold), fold(en.of(c.code) ?? c.name)] })),
  { code: EU_EEA, keys: ["eu/eea", "eu eea", "eu", "eea", "european union", "european economic area"] },
];
export function resolveCountry(text: string): string | null {
  const q = fold(text); if (!q) return null;
  const up = text.trim().toUpperCase(); if (BY_CODE.has(up)) return up;
  return NAMES.find((n) => n.keys.includes(q))?.code ?? null;
}
// Search for the picker: exact code, then names that start with the text, then names that contain it. The group token is a result too.
export function findCountries(query: string, limit = 8, exclude: readonly string[] = []): { code: string; name: string; native?: string }[] {
  const q = fold(query); if (!q) return [];
  const score = (n: { code: string; keys: string[] }) => (n.code.toLowerCase() === q ? 0 : n.keys.some((k) => k === q) ? 1 : n.keys.some((k) => k.startsWith(q)) ? 2 : n.keys.some((k) => k.split(" ").some((w) => w.startsWith(q))) ? 3 : n.keys.some((k) => q.length >= 3 && k.includes(q)) ? 4 : 9);
  return NAMES.filter((n) => !exclude.includes(n.code)).map((n) => ({ n, s: score(n) })).filter((x) => x.s < 9).sort((a, b) => a.s - b.s || (a.n.code === EU_EEA ? -1 : 0) - (b.n.code === EU_EEA ? -1 : 0))
    .slice(0, limit).map(({ n }) => (n.code === EU_EEA ? { code: EU_EEA, name: EU_EEA } : BY_CODE.get(n.code)!));
}
// The country a free-text country (as typed under Hard facts, e.g. "UK", "España") stands for, if it can be told.
export const countryFromText = (text: string): string | null => { const c = resolveCountry(text); return c && c !== EU_EEA ? c : null; };

// The CV line. Empty list: no line at all. English names (the CV font prints them), the group token as "EU/EEA".
export const AUTHORISED_PREFIX = "Authorised to work in:";
export const authorisedLine = (list: readonly string[]): string => (list.length ? `${AUTHORISED_PREFIX} ${list.map(countryName).join(", ")}` : "");

// ISO 4217 currencies, from the platform's list.
const CODES4217: string[] = (() => { try { return (Intl as unknown as { supportedValuesOf(k: string): string[] }).supportedValuesOf("currency"); } catch { return ["EUR", "GBP", "USD"]; } })();
const cn = new Intl.DisplayNames(["en"], { type: "currency" });
export const CURRENCIES: readonly { code: string; name: string }[] = CODES4217.map((code) => ({ code, name: (() => { try { return cn.of(code) ?? code; } catch { return code; } })() }));
export const isCurrencyCode = (x: unknown): x is string => typeof x === "string" && CODES4217.includes(x);
export function findCurrencies(query: string, limit = 8): { code: string; name: string }[] {
  const q = fold(query); if (!q) return ["GBP", "EUR", "USD", "CAD", "AUD", "CHF"].map((code) => CURRENCIES.find((c) => c.code === code)!).filter(Boolean).slice(0, limit);
  const score = (c: { code: string; name: string }) => (c.code.toLowerCase() === q ? 0 : fold(c.name).startsWith(q) ? 1 : c.code.toLowerCase().startsWith(q) ? 2 : fold(c.name).split(" ").some((w) => w.startsWith(q)) ? 3 : q.length >= 3 && fold(c.name).includes(q) ? 4 : 9);
  const common = ["GBP", "EUR", "USD", "CAD", "AUD", "CHF", "JPY", "INR"], rank = (c: { code: string }) => (common.includes(c.code) ? common.indexOf(c.code) : 99);
  return CURRENCIES.map((c) => ({ c, s: score(c) })).filter((x) => x.s < 9).sort((a, b) => a.s - b.s || rank(a.c) - rank(b.c)).slice(0, limit).map((x) => x.c);
}

// A sensible first currency for a person's own country (the picker starts here; it is only a starting point, never stored until the person enters an amount).
const EURO = new Set(["AT", "BE", "HR", "CY", "EE", "FI", "FR", "DE", "GR", "IE", "IT", "LV", "LT", "LU", "MT", "NL", "PT", "SK", "SI", "ES"]);
const OWN: Record<string, string> = { GB: "GBP", US: "USD", CA: "CAD", AU: "AUD", NZ: "NZD", CH: "CHF", JP: "JPY", IN: "INR", SE: "SEK", NO: "NOK", DK: "DKK", PL: "PLN", CZ: "CZK", HU: "HUF", RO: "RON", BG: "BGN", BR: "BRL", MX: "MXN", ZA: "ZAR", SG: "SGD", HK: "HKD", AE: "AED", CN: "CNY", KR: "KRW", TR: "TRY", IL: "ILS", NG: "NGN", KE: "KES", EG: "EGP", PH: "PHP", ID: "IDR", MY: "MYR", TH: "THB", AR: "ARS", CL: "CLP", CO: "COP", PE: "PEN", IS: "ISK", UA: "UAH" };
export const currencyForCountry = (code: string | null | undefined): string => (code && EURO.has(code) ? "EUR" : (code && OWN[code]) || "USD");

// Does this text name the country `code` (any of its names, folded, as whole words)? Used to check that a quote really establishes the country it is given for.
export function mentionsCountry(text: string, code: string): boolean {
  const f = ` ${fold(text).replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ")} `, keys = NAMES.find((n) => n.code === code)?.keys ?? [fold(code)];
  return keys.some((k) => { const q = k.replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim(); return q.length >= 2 && f.includes(` ${q} `); });
}
