// The shapes the engine reads a persona in, and the small text helpers around them (contact masking, number tokens, markdown pieces for the importer). No AI.
// Contact details are removed before ANY text goes to a model: the CV header gets them from the template.


export type Employer = string; // a role id (was a fixed union of three employer names; made generic in phase 1 step 2)
export type Bullet = { id: string; tags: string[]; text: string; status: string; employer: Employer; ventureOnly: boolean };
export type Archetype = { id: number; name: string; headline: string; tags: string[] };
export type Skills = { allowed: string[]; removed: string[]; unverified: string[]; knownGaps: string[] };
export type Persona = {
  text: string;                       // what models see (contact lines removed), as <file> blocks
  hash: string;
  files: Record<string, string>;      // raw file contents (code only)
  bullets: Bullet[]; skills: Skills; archetypes: Archetype[]; numbers: Set<string>;
};

// Phone numbers: "+" international form, UK-style local numbers with spaces or dashes ("07700 900123", "0113 496 0000"), or 10+ digit runs.
// Date ranges like "2021 - 2022" and money like "$500K" are not matched. (Fixed 2026-11-16: UK local numbers with spaces used to pass through.)
export const PHONE = /\+\d[\d ()-]{7,}\d|\b0\d{3,4}[ -]?\d{3}[ -]?\d{3,4}\b|\b0\d{2}[ -]?\d{4}[ -]?\d{4}\b|\b\d{10,}\b/g;
const PHONE_TEST = new RegExp(PHONE.source);

// Lines with an email address, a LinkedIn link or a phone number never reach a model.
export function minimise(markdown: string): string {
  return markdown.split("\n").filter((l) => !/@[A-Za-z0-9-]+\.[A-Za-z]{2,}/.test(l) && !/linkedin\.com/i.test(l) && !PHONE_TEST.test(l)).join("\n");
}

// Masks contact details inside a line (for text that must keep the rest of the line, like the CV's header).
export const maskContacts = (s: string) => s.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[email]").replace(/(https?:\/\/)?(www\.)?linkedin\.com\/[^\s|]*/gi, "[linkedin]").replace(PHONE, "[phone]");

// The person's OWN links (GitHub, website) are printed on the CV by code and never go to a model: wherever they appear (with or without https://, www. or a trailing slash, any case), they become [link].
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
export function maskOwnLinks(text: string, links: (string | undefined)[], mark = "[link]"): string {
  let out = text;
  for (const l of links) {
    const core = (l ?? "").trim().replace(/^https?:\/\//i, "").replace(/^www\./i, "").replace(/[/\s]+$/, "");
    if (core.length < 4) continue;
    out = out.replace(new RegExp(`(?<![\\w.@/-])(?:https?://)?(?:www\\.)?${esc(core)}(?![\\w-])(?!\\.[A-Za-z0-9])(?:/[^\\s|)]*)?`, "gi"), (m) => mark + (m.match(/[.,;:!?]+$/)?.[0] ?? "")); // sentence punctuation after the link stays
  }
  return out;
}

// What a redaction leaves in the text. A fact that still holds one of these was cut by the redaction: it is NEVER trusted, whatever path tries to trust it (enforced in profile-v2.ts on every save and load).
export const PLACEHOLDER = /\[(?:link|email|phone|linkedin|name)\]/i;

// ALL of the person's own hard facts, masked in any text that goes to a model (see withOwnFactsMasking in agents/provider.ts). Each kind keeps whole-word / whole-URL boundaries: another person's similar
// name, handle or number is left alone.
export type OwnFacts = { name?: string; email?: string; phone?: string; linkedin?: string; github?: string; website?: string };
const NAME_PARTICLES = new Set(["de", "da", "del", "van", "von", "der", "den", "la", "le", "di", "bin", "al", "el"]);
const digitsOf = (s: string) => s.replace(/\(0\)/g, "").replace(/\D/g, "").replace(/^00/, "");
const natl = (d: string) => d.replace(/^0+/, "");
export function maskOwnFacts(text: string, f: OwnFacts, o: { context?: boolean } = {}): string {
  let out = text;
  out = maskOwnLinks(out, [f.github, f.website]);
  out = maskOwnLinks(out, [f.linkedin], "[linkedin]");
  const mail = (f.email ?? "").trim();
  if (mail.includes("@")) out = out.replace(new RegExp(`(?<![\\w.%+-])${esc(mail)}(?![\\w-]|\\.\\w)`, "gi"), "[email]"); // an email on a LONGER domain (rhea@example.test.au) is someone else's: left whole
  const own = digitsOf(f.phone ?? "");
  if (own.length >= 7) { // any common formatting, with or without the country code; the number is matched on ITS OWN line (never across a line break) and trailing groups that are not part of it (a year) are left alone
    const same = (d: string) => d.length >= 7 && (d === own || natl(d).endsWith(natl(own)) || natl(own).endsWith(natl(d)));
    out = out.replace(/(?<![\d])\+?\(?\d[\d \t().\-]{5,}\d(?![\d])/g, (m) => {
      const groups = m.split(/([ \t().\-]+)/);
      for (let k = groups.length; k >= 1; k--) { const head = groups.slice(0, k).join(""), d = digitsOf(head); if (k % 2 === 1 && same(d)) return "[phone]" + groups.slice(k).join(""); }
      return m;
    });
  }
  const name = (f.name ?? "").replace(/\s+/g, " ").trim(), words = name.split(" ").filter(Boolean);
  const edge = (core: string) => `(?<![\\p{L}\\p{N}@_/\\-]|[\\p{L}\\p{N}]\\.)${core}(?![\\p{L}\\p{N}@_/]|-[\\p{L}\\p{N}]|\\.[\\p{L}\\p{N}])`; // whole word, never a piece of a longer token (an email, a web address, a handle, a hyphenated word)
  if (words.length >= 2) out = out.replace(new RegExp(edge(words.map(esc).join("\\s+")), "giu"), "[name]"); // the confirmed full name, anywhere
  if (o.context && words.length >= 1) {
    // A single part of the name (Will, Rose, Young, May...) is also a common word: it is masked ONLY where the text is clearly addressing or naming the person, never on capitalisation alone.
    const parts = [...new Set(words.filter((w) => [...w.replace(/[^\p{L}]/gu, "")].length >= 2 && !NAME_PARTICLES.has(w.toLowerCase())))].map(esc).join("|"); if (parts) {
      const P = `(?:${parts})`, title = "(?:(?:mr|mrs|ms|miss|mx|dr)\\.?\\s+)?";
      out = out.replace(new RegExp(`(\\b(?:hi|hello|hey|hiya|dear|good\\s+(?:morning|afternoon|evening))[,\\s]+${title})${P}(?![\\p{L}\\p{N}@_/-])`, "giu"), "$1[name]"); // a greeting: "Hi Will,"
      out = out.replace(new RegExp(`((?:^|\\n)[ \\t]*(?:full\\s+)?(?:name|candidate|applicant|from)\\s*:[ \\t]*)${P}(?:[ \\t]+${P})*`, "giu"), "$1[name]"); // a name field: "Name: Will", "Candidate: Will Young"
      out = out.replace(new RegExp(`(\\b(?:thanks|thank\\s+you|regards|kind\\s+regards|best\\s+regards|best\\s+wishes|best(?=[ \\t]*[,\\n])|cheers|sincerely|yours\\s+sincerely|yours\\s+faithfully)[ \\t]*[,!.]?[ \\t]*(?:\\r?\\n[ \\t]*)?)${P}(?=[ \\t]*[.!,;]?[ \\t]*(?:\\r?\\n|\\\\n|["\\]})]|$))`, "giu"), "$1[name]"); // a sign-off (also inside JSON text, where a line break shows as \\n): "Thanks, Will."
    }
  }
  return out;
}

export const unescapeMd = (s: string) => s.replace(/\\([$*_#&%])/g, "$1");
export const BULLET_LINE = /^- \[([A-Za-z0-9_]+)\] \[([^\]]+)\] (.+) \[(confirmed|cv|unverified|retired)\](?: \(.*\))?$/;

const splitList = (s: string, seps: RegExp) => s.replace(/\*\*/g, "").replace(/\.\s*$/, "").split(seps).map((x) => x.trim()).filter(Boolean);
export function parseSkills(factsMd: string): Skills {
  const line = (re: RegExp) => (factsMd.match(re) ?? [])[1]?.trim();
  const allowed = line(/^Confirmed\/on CV:\s*(.+)$/m);
  if (!allowed) throw new Error('the facts file has no "Confirmed/on CV:" skills line');
  const gapsBlock = (factsMd.match(/^## Known gaps[^\n]*\n+([\s\S]*?)(?=\n## |\s*$)/m) ?? [])[1] ?? "";
  return {
    allowed: splitList(allowed, /[;,]/),
    removed: splitList(line(/^\*\*Removed \(do not list\):\*\*\s*(.+)$/m) ?? "", /[,]/),
    unverified: splitList(line(/^Unverified \(ask before use\):\s*(.+)$/m) ?? "", /[,]/),
    knownGaps: splitList(gapsBlock.trim(), /[,/]/),
  };
}

export function parseArchetypes(md: string): Archetype[] {
  const out: Archetype[] = [];
  for (const line of md.split("\n")) {
    const c = line.split("|").map((x) => x.trim());
    if (c.length >= 5 && /^\d+$/.test(c[1])) out.push({ id: Number(c[1]), name: c[2], headline: c[3], tags: c[4].split(",").map((t) => t.trim()).filter(Boolean) });
  }
  return out;
}

export const numberTokens = (s: string): string[] => (s.match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map((t) => t.replace(/,/g, "").replace(/\.$/, ""));
