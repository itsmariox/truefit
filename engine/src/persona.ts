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
// The person's hard facts, as the masker wants them (from any profile shape that has an identity).
export const ownFactsOf = (p: { identity: { name: string; email?: string; phone?: string; linkedin?: string; github?: string; website?: string } }): OwnFacts => ({ name: p.identity.name, email: p.identity.email, phone: p.identity.phone, linkedin: p.identity.linkedin, github: p.identity.github, website: p.identity.website });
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
  if (own.length >= 7) { // any common formatting, with or without the country code. The number is found as a sub-run of a longer run of digit groups ("Reference 2025 07700 900123"), on ITS OWN line, and only its digits are masked.
    const same = (d: string) => d.length >= 7 && (d === own || natl(d).endsWith(natl(own)) || natl(own).endsWith(natl(d)));
    out = out.replace(/(?<![\d])\+?\(?\d[\d \t().\-]{5,}\d(?![\d])/g, (m) => {
      const g = m.split(/([ \t().\-]+)/); // digit groups at even places, separators at odd ones
      const res: string[] = []; let a = 0;
      while (a < g.length) { // every occurrence: a window of groups is grown only until it is longer than the number could be, so the scan stays linear
        let acc = "", hit = -1;
        for (let b = a; b < g.length; b += 2) {
          if (!(g[b] === "0" && /\($/.test(g[b - 1] ?? "") && /^\)/.test(g[b + 1] ?? ""))) acc += g[b].replace(/\D/g, ""); // "(0)" is not part of the number
          if (acc.length > own.length + 6 && b > a) break;
          if (same(acc.replace(/^00/, ""))) { hit = b; break; }
        }
        if (hit >= 0) { res.push("[phone]"); a = hit + 1; if (a < g.length) res.push(g[a]); a += 1; } else { res.push(g[a]); if (a + 1 < g.length) res.push(g[a + 1]); a += 2; }
      }
      return res.join("");
    });
  }
  const name = (f.name ?? "").replace(/\s+/g, " ").trim(), words = name.split(" ").filter(Boolean);
  const edge = (core: string) => `(?<![\\p{L}\\p{N}@_/\\-]|[\\p{L}\\p{N}]\\.)${core}(?![\\p{L}\\p{N}@_/]|-[\\p{L}\\p{N}]|\\.[\\p{L}\\p{N}])`; // whole word, never a piece of a longer token (an email, a web address, a handle, a hyphenated word)
  if (words.length >= 2) out = out.replace(new RegExp(edge(words.map(esc).join("\\s+")), "giu"), "[name]"); // the confirmed full name, anywhere
  if (o.context && words.length >= 1) {
    // A single part of the name (Will, Rose, Young, May...) is also a common word, a longer word or someone else's name: it is masked ONLY as a COMPLETE token in a clear personal context
    // (a greeting, a name field, a sign-off) followed by a clear delimiter. Line breaks count the same whether real or serialised as text (\n inside a JSON string).
    const mine = new Set(words.map((w) => w.toLowerCase().replace(/[^\p{L}]/gu, "")).filter((w) => w.length >= 2 && !NAME_PARTICLES.has(w)));
    const parts = [...mine].map(esc).join("|"); if (parts) {
      const NL = "(?:\\r\\n|\\n|\\r|\\\\r\\\\n|\\\\n|\\\\r)";
      const whole = `(?:${parts})(?![\\p{L}\\p{N}@_/'’-]|\\.[\\p{L}\\p{N}]|-\\p{L})`; // a complete token
      const clear = `(?=[ \\t]*(?:[,.!?:;]|${NL}|["\\]})]|$)|[ \\t]+[^\\p{L}\\s])`; // then a delimiter: punctuation, a line end, or a space and a non-letter
      const title = "(?:(?:mr|mrs|ms|miss|mx|dr)\\.?\\s+)?";
      out = out.replace(new RegExp(`(\\b(?:hi|hello|hey|hiya|dear|good\\s+(?:morning|afternoon|evening))[,\\s]+${title})${whole}${clear}`, "giu"), "$1[name]"); // "Hi Will,"
      out = out.replace(new RegExp(`((?:^|${NL})[ \\t]*(?:full\\s+)?(?:name|candidate|applicant|from)[ \\t]*:[ \\t]*)((?:(?!${NL})[^\\n\\r])*)`, "giu"), (m0, lead: string, value: string) => { // "Name: Will", "Candidate: Will Young": the WHOLE value must be the person's own name
        const toks = value.trim().replace(/[.,;]$/, "").split(/\s+/).filter(Boolean);
        return toks.length && toks.every((t) => mine.has(t.toLowerCase().replace(/[^\p{L}]/gu, "")) && !/[@/_]/.test(t)) ? lead + "[name]" + value.slice(value.trimEnd().length) : m0;
      });
      out = out.replace(new RegExp(`(\\b(?:thanks|thank\\s+you|regards|kind\\s+regards|best\\s+regards|best\\s+wishes|best(?=[ \\t]*[,\\n\\\\])|cheers|sincerely|yours\\s+sincerely|yours\\s+faithfully)(?:[ \\t]*[,!.]?[ \\t]*${NL}[ \\t]*|[ \\t]*[,!.][ \\t]*|[ \\t]+))${whole}${clear}`, "giu"), "$1[name]"); // "Thanks, Will."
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
