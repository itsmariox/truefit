// CV import (phase 5b): what is sent to Claude, and what is done with the answer. Pure functions, no AI, no files.
// PRIVACY: the CV text is sent to Claude, but first every email address, phone number and LinkedIn link is replaced (`importableText`); the name is NOT removed (it is part of the CV text and is
// not needed or used by the import, and the Importer is told to leave it out). Nothing from the answer is trusted: every item becomes a DRAFT, text must appear in the CV, limits are enforced.
import { cleanText } from "./profile.ts";
import type { Profile, ProfileBullet, Role } from "./profile.ts";

export const IMPORT_LIMITS = { chars: 60_000, roles: 30, bulletsPerRole: 14, bulletChars: 400, skills: 60, education: 12, field: 120 };
export const importableText = (raw: string): string => cleanText(String(raw).replace(/\r/g, "")).slice(0, IMPORT_LIMITS.chars);
// `cleanText` also collapses all whitespace; keep line breaks for the model by masking line by line.
// Beyond cleanText (email, LinkedIn, common phone shapes) the import also masks: phone numbers with brackets or dots, obfuscated emails ("name [at] site.com") and profile links on common sites (found by the independent review, 2026-11-18). Postal addresses are NOT masked: they cannot be told apart from role text reliably.
const EXTRA_PHONE = /(?<![\d/])(?:\+|00[ ]?)?\(?\d{2,5}\)?[ .-]?\d{3,4}[ .-]?\d{3,4}(?:[ .-]?\d{2,4})?(?![\d/])/g;
const OBFUSCATED_EMAIL = /[\w.+-]+\s*[\[(]\s*at\s*[\])]\s*[\w-]+(?:\s*[\[(]\s*dot\s*[\])]\s*|\.)[\w.-]+/gi;
const PROFILE_LINK = /\b(?:https?:\/\/)?(?:www\.)?(?:github\.com|gitlab\.com|twitter\.com|x\.com|instagram\.com|facebook\.com|behance\.net|dribbble\.com|medium\.com)\/[^\s|,;]+/gi;
const maskExtra = (l: string) => l.replace(OBFUSCATED_EMAIL, "[email]").replace(PROFILE_LINK, "[link]").replace(EXTRA_PHONE, (m) => (m.replace(/\D/g, "").length >= 9 && (/^[+0(]/.test(m.trim()) || /\d\.\d/.test(m)) ? "[phone]" : m));
// A personal website, portfolio or blog is the person's own contact detail: it never goes to the model, even on the FIRST import when the profile is still empty. Two local rules: a line LABELLED as one
// ("Website: ...", "Portfolio: ...", "Personal site", "Blog", "GitHub", "Homepage") is blanked after its label, and any web address in the header block (the first lines, where the contact details sit)
// is masked. Employer and company addresses in the role text (below the header) are kept.
const LABELLED = /^(\s*(?:personal\s+)?(?:web\s?site|portfolio|personal\s+(?:site|page)|blog|home\s?page|github|site|url|links?|online)\s*[:\u2013-]\s*).+$/i;
const ADDRESS = /\b(?:https?:\/\/|www\.)[^\s|,;)]+|\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|net|org|io|dev|me|co|uk|app|site|xyz|info|design|studio|online|blog|tech|ai|test|eu|de|es|fr|nl)\b(?:\/[^\s|,;)]*)?/gi;
const HEADER_LINES = 8;
// A generic label ("Website:", "Site:") marks a contact line ONLY when what follows it is just an address (one token, optionally with closing punctuation). When it introduces a sentence
// ("Website: launched employer.com to support a campaign") the line is the person's work and keeps its employer address.
const ONLY_ADDRESS = /^(?:https?:\/\/|www\.)?[^\s/]+\.[a-z]{2,}(?:\/\S*)?[.,;]?$/i;
const labelsAnAddress = (t: string): boolean => { const m = t.match(LABELLED); return !!m && ONLY_ADDRESS.test(t.slice(m[1].length).trim()); };
export { PLACEHOLDER } from "./persona.ts";
// First-person or clearly personal wording ("my portfolio", "my GitHub", "personal site") anywhere in the CV: the address on that line is the person's own.
const PERSONAL = /\b(?:my|personal)\s+(?:own\s+)?(?:web\s?site|portfolio|site|blog|github|home\s?page|page|online\s+\w+)\b|\bpersonal\s+(?:site|website|portfolio|blog)\b/i;
// A role, date or company line in a headingless CV ("2020-2025 Engineer at employer.com") is not contact detail.
const ROLE_LINE = /\b(?:19|20)\d{2}\s*(?:[-\u2013\u2014]|to)\s*(?:(?:19|20)\d{2}|present|now|current)\b|\bat\s+\S/i;
const SECTION = /^\s*(?:work\s+)?(?:experience|employment|professional\s+experience|career|profile|summary|about|skills|education|projects|languages|certifications?)\s*:?\s*$/i;
// ---------- the name, from the raw text, by code (also what the person is shown to confirm) ----------
const HEADINGS = /^(curriculum vitae|resume|résumé|cv|profile|contact|personal details|personal statement|summary|about me)$/i;
const PARTICLES = new Set(["de", "da", "del", "van", "von", "der", "den", "la", "le", "di", "bin", "al", "el"]);
// Words that make a line a JOB TITLE (or a field of work), not a person's name: "Marketing Lead", "Senior Engineer".
const TITLE_WORDS = /\b(manager|lead|engineer|developer|designer|executive|director|analyst|consultant|officer|assistant|coordinator|specialist|administrator|architect|scientist|technician|intern|apprentice|head|chief|principal|senior|junior|associate|marketing|sales|product|software|data|finance|operations|account|project|customer|support|business|digital|content|creative|research|hr|recruiter|teacher|nurse|accountant|writer|editor)\b/i;
const CONTACTISH = /@[A-Za-z0-9-]+\.[A-Za-z]{2,}|linkedin\.com|\+\d[\d ()-]{7,}|\b0\d{3,4}[ -]?\d{3}[ -]?\d{3,4}\b/i;
// Where the person's name is, by code: an explicit name field ("Name:", "Full name:", "Candidate:") first, else a name-shaped line at the top. A line in ANY case counts when contact-header evidence
// follows it (an email, a phone number or a LinkedIn link within the next three lines, or an email whose local part matches the line). Without that evidence it must look like a capitalised name and
// must not be made of job-title words.
const NAME_FIELD = /^(\s*(?:full\s+name|name|candidate)\s*[:\u2013\u2014-]\s*)(.*)$/i;
// The value of a name field is parsed on its own: contacts written on the same line ("Name: Rhea Exampleperson | rhea@example.test") are cut off first.
const fieldValue = (rest: string): string => rest.split(/\s*[|\u00b7\u2022\t]\s*|\s*,\s*(?=\S*@)/)[0].trim();
const titleCase = (w: string) => w.charAt(0).toLocaleUpperCase() + w.slice(1);
export function findName(raw: string): { name: string; line: string; field: boolean } | null {
  const all = raw.replace(/\r/g, "").split("\n").map((l) => l.trim()).filter(Boolean), lines = all.slice(0, 12);
  for (const line of all.slice(0, 15)) { const m = line.match(NAME_FIELD); if (!m) continue; const v = fieldValue(m[2]); if (v && v.length <= 50 && !/[\d@:/]/.test(v) && v.split(/\s+/).length <= 4) return { name: v.replace(/\s+/g, " "), line, field: true }; } // an explicit label counts anywhere in the first lines: blank lines do not end the search
  for (let i = 0; i < Math.min(lines.length, 8); i++) {
    const line = lines[i];
    if (line.length > 50 || /[\d@:/|]/.test(line) || HEADINGS.test(line)) continue;
    const words = line.split(/\s+/); if (words.length < 2 || words.length > 4) continue;
    const near = lines.slice(i + 1, i + 4), contactHeader = near.some((l) => CONTACTISH.test(l));
    const local = (near.map((l) => l.match(/([A-Za-z0-9._%+-]+)@/)?.[1]).find(Boolean) ?? "").toLowerCase().split(/[._%+-]+/).filter((t) => t.length >= 2);
    const matchesMail = local.length > 0 && words.some((w) => local.includes(w.toLowerCase().replace(/[^\p{L}]/gu, "")));
    const looksLikeName = words.every((w) => /^\p{Lu}[\p{L}'’.-]*$/u.test(w) || PARTICLES.has(w.toLowerCase())), anyCase = words.every((w) => /^[\p{L}][\p{L}'’.-]*$/u.test(w));
    if ((contactHeader || matchesMail) && (looksLikeName || matchesMail || !TITLE_WORDS.test(line))) { if (anyCase) return { name: words.map((w) => (PARTICLES.has(w.toLowerCase()) ? w : titleCase(w))).join(" "), line, field: false }; continue; }
    if (looksLikeName && !TITLE_WORDS.test(line)) return { name: words.join(" "), line, field: false };
  }
  return null;
}
export const proposeName = (raw: string): string | null => findName(raw)?.name ?? null;

// The person's own name and personal site must not reach the model on a FIRST import either, when nothing is saved yet to mask. The name is the likely name line at the top (the one proposed to the person);
// a personal site is an address whose host carries a part of that name (a bare address like jane-doe.dev lower in the CV). Employer addresses stay.
const personalHosts = (raw: string, name: string | null): string[] => {
  const hosts = new Set<string>(); const parts = (name ?? "").toLowerCase().split(/\s+/).map((w) => w.replace(/[^a-z]/g, "")).filter((w) => w.length >= 3 && !PARTICLES.has(w));
  for (const m of raw.matchAll(ADDRESS)) { const host = m[0].replace(/^https?:\/\//i, "").replace(/^www\./i, "").split(/[/?#]/)[0].toLowerCase(); const label = host.split(".")[0], tokens = label.split(/[-_]/), hit = parts.filter((p) => tokens.includes(p)); if (hit.length >= 2 || (parts.length >= 2 && (label === parts.join("") || tokens.join("") === parts.join("")))) hosts.add(host); else if (parts.length === 1 && tokens.includes(parts[0])) hosts.add(host); /* a host that carries the name (jane-doe.dev, janedoe.com) anywhere; a SURNAME alone (young-studio.example.test) never overrides the experience context: such an address in the header block is still masked by the header rule */ }
  return [...hosts]; // personal evidence only: a host that carries the name. The work email's host is NOT personal (an employer's address in the experience stays)
};
// `before`: the privacy-list masker. It runs on the WHOLE text after the name and personal-site hints were read from the ORIGINAL text, and before the cut to the limit.
export const maskForImport = (raw: string, o: { header?: boolean; before?: (t: string) => string } = {}): string => maskCvText(raw, o, IMPORT_LIMITS.chars);
// The same masking with NO cut (Talk): the hints (name, personal sites) come from the COMPLETE original text, the whole of it is masked, and the caller then splits the masked text into sections.
export const maskCvFull = (raw: string, o: { header?: boolean; before?: (t: string) => string } = {}): string => maskCvText(raw, o, Infinity);
function maskCvText(raw: string, o: { header?: boolean; before?: (t: string) => string }, cap: number): string { // header: false for one fact on its own (it is not the top of a CV)
  let seen = 0, header = o.header ?? true;
  const text = String(raw).replace(/\r/g, ""), first = o.header !== false, found = first ? findName(text) : null, name = found?.name ?? null, hosts = first ? personalHosts(text, name) : [];
  let nameMasked = false; // only the guessed name LINE in the header block is masked: an unconfirmed guess never drives masking of its words elsewhere
  return text.split("\n").map((l) => {
    let t = maskExtra(cleanText(l)); if (found && !nameMasked && (header || found.field) && l.trim() === found.line) { t = found.field ? t.replace(new RegExp(`(?<![\\p{L}\\p{N}])${found.name.split(/\s+/).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s+")}(?![\\p{L}\\p{N}])`, "iu"), "[name]") : "[name]"; nameMasked = true; } if (hosts.length) t = t.replace(ADDRESS, (m) => (hosts.includes(m.replace(/^https?:\/\//i, "").replace(/^www\./i, "").split(/[/?#]/)[0].toLowerCase()) ? "[link]" : m)); if (labelsAnAddress(t) || PERSONAL.test(t)) t = t.replace(ADDRESS, "[link]"); // only the address itself is replaced, never the rest of the line
    if (header && (!t.trim() ? seen > 0 : SECTION.test(t))) header = false; // the header ends at the first blank line or the first section title
    if (header && t.trim() && ++seen <= HEADER_LINES && !ROLE_LINE.test(t)) t = t.replace(ADDRESS, "[link]");
    return t;
  }).join("\n").replace(/\n{3,}/g, "\n\n").trim().replace(/^[\s\S]*$/, (all) => (o.before ? o.before(all) : all).slice(0, cap));
}

type Raw = { roles?: unknown; skills?: unknown; education?: unknown };
export type ImportResult = { profile: Profile; added: { roles: number; bullets: number; skills: number; education: number }; notFromCv: number; dropped: number };
const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const str = (x: unknown, max: number) => (typeof x === "string" ? cleanText(x).slice(0, max) : "");
const ym = (y: unknown, m: unknown) => (Number.isInteger(y) && (y as number) >= 1950 && (y as number) <= 2100 ? { y: y as number, m: Number.isInteger(m) && (m as number) >= 1 && (m as number) <= 12 ? (m as number) : 1 } : null);
let seq = 0; const id = (p: string) => `${p}${Date.now().toString(36)}${(seq++).toString(36)}`;

// Merges the Importer's answer into a COPY of the profile. Everything added is a draft. A bullet whose words are not found in the CV text is still added (as a draft) but counted in notFromCv,
// so the screen can tell the person to check it; skills and education lines not found in the CV are dropped (the Importer was told never to add any).
export function mergeImport(profile: Profile, raw: Raw, cvText: string): ImportResult {
  const L = IMPORT_LIMITS, out: Profile = JSON.parse(JSON.stringify(profile)), source = norm(cvText);
  let dropped = 0, notFromCv = 0; const added = { roles: 0, bullets: 0, skills: 0, education: 0 };
  const have = new Set(out.roles.flatMap((r) => r.bullets.map((b) => norm(b.text)))), haveSkill = new Set(out.skills.map((s) => norm(s.name))), haveEdu = new Set(out.education.map((e) => norm(e.text)));
  for (const r of (Array.isArray(raw.roles) ? raw.roles : []).slice(0, L.roles) as Record<string, unknown>[]) {
    const title = str(r?.title, L.field), company = str(r?.company, L.field); if (!title && !company) { dropped++; continue; }
    const bullets: ProfileBullet[] = [];
    for (const b of (Array.isArray(r.bullets) ? r.bullets : []).slice(0, L.bulletsPerRole) as Record<string, unknown>[]) {
      const text = str(b?.text, L.bulletChars); if (!text || have.has(norm(text))) { if (text) dropped++; continue; }
      if (typeof b?.text === "string" && cleanText(b.text) !== b.text.replace(/\s+/g, " ").trim()) { dropped++; continue; } // it held a contact detail the model should not have: skip it
      if (!source.includes(norm(text))) notFromCv++;
      have.add(norm(text)); bullets.push({ id: id("b"), text, tags: (Array.isArray(b?.tags) ? b.tags : []).map((t) => str(t, 30).toLowerCase()).filter(Boolean).slice(0, 3), status: "draft" });
    }
    const role: Role = { id: id("r"), title: title || "Role", company: company || "Company", location: str(r.location, L.field), start: ym(r.start_year, r.start_month), end: r.current === true ? "present" : ym(r.end_year, r.end_month), status: "draft", bullets };
    out.roles.push(role); added.roles++; added.bullets += bullets.length;
  }
  for (const s of (Array.isArray(raw.skills) ? raw.skills : []).slice(0, L.skills)) { const n = str(s, 60); if (!n || haveSkill.has(norm(n))) continue; if (!source.includes(norm(n))) { dropped++; continue; } haveSkill.add(norm(n)); out.skills.push({ name: n, status: "draft" }); added.skills++; }
  for (const e of (Array.isArray(raw.education) ? raw.education : []).slice(0, L.education)) { const t = str(e, 200); if (!t || haveEdu.has(norm(t))) continue; if (!source.includes(norm(t))) { dropped++; continue; } haveEdu.add(norm(t)); out.education.push({ id: id("e"), text: t, status: "draft" }); added.education++; }
  return { profile: out, added, notFromCv, dropped };
}
