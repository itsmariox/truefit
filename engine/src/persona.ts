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

// What a redaction leaves in the text. A fact that still holds one of these was cut by the redaction: it is NEVER trusted, whatever path tries to trust it (enforced in profile-v2.ts on every save and load).
export const PLACEHOLDER = /\[(?:link|email|phone|linkedin|name)\]/i;

// ALL of the person's own hard facts, masked in any text that goes to a model (see withOwnFactsMasking in agents/provider.ts). A masker is COMPILED once from any number of sets (the current details and
// the whole identity history), then applied to each text in ONE pass: every kind is matched against the ORIGINAL text and the longest, most specific match wins (a saved "Will Young Smith" beats a
// saved "Will Young"). Values are looked up in hash sets (candidates are found by scanning the text once), so the cost does not grow with the number of saved values. Each kind keeps whole-word /
// whole-URL boundaries: another person's similar name, handle, address or number is left alone.
export type OwnFacts = { name?: string; email?: string; phone?: string; linkedin?: string; github?: string; website?: string };
// The person's hard facts, as the masker wants them (from any profile shape that has an identity).
export const ownFactsOf = (p: { identity: { name: string; email?: string; phone?: string; linkedin?: string; github?: string; website?: string } }): OwnFacts => ({ name: p.identity.name, email: p.identity.email, phone: p.identity.phone, linkedin: p.identity.linkedin, github: p.identity.github, website: p.identity.website });
const SUFFIX = new Set(["jr", "sr", "ii", "iii", "iv"]);
const NAME_PARTICLES = new Set(["de", "da", "del", "van", "von", "der", "den", "la", "le", "di", "bin", "al", "el"]);
export const digitsOf = (s: string) => s.replace(/\(0\)/g, "").replace(/\D/g, "").replace(/^00/, "");
const natl = (d: string) => d.replace(/^0+/, "");
// One canonical form per kind, so equivalent values are one value: names case-folded with single spaces, emails lower-case, phones as digits, links as a lower-case host/path without scheme, www or trailing slash.
export const normaliseFact = (kind: string, v: string): string => {
  const t = (v ?? "").normalize("NFC").trim();
  if (kind === "name") return t.replace(/\s+/g, " ").toLocaleLowerCase();
  if (kind === "email") return t.toLowerCase();
  if (kind === "phone") return digitsOf(t);
  return t.replace(/^https?:\/\//i, "").replace(/^www\./i, "").replace(/[?#].*$/s, "").replace(/[/\s]+$/, "").toLowerCase(); // linkedin, github, website: host + path only (no scheme, www, ?query, #fragment or trailing slash), on BOTH sides of a comparison
};
const letters = (w: string) => w.toLowerCase().replace(/[^\p{L}]/gu, "");
type Span = { a: number; b: number; r: string };
export type Masker = { mask(text: string, o?: { context?: boolean }): string };
const NL = "(?:\\r\\n|\\n|\\r|\\\\r\\\\n|\\\\n|\\\\r)"; // a line break, real or serialised as text inside JSON
const TOKEN = /[\p{L}\p{N}]+(?:[-'’.][\p{L}\p{N}]+)*/gu;
const LINK = /(?<![\w.@/-])(?:https?:\/\/)?(?:www\.)?((?:[a-z0-9-]+\.)+[a-z]{2,})(\/[^\s|)?#]*)?([?#][^\s|)]*)?/gi; // host, path, then ?query / #fragment (part of the same link)
const EMAIL = /(?<![\w.%+-])[A-Za-z0-9._%+-]+@(?:[A-Za-z0-9-]+\.)+[A-Za-z]{2,}(?![\w-]|\.\w)/g; // an address that continues ("-other", ".au") is someone else's: not a match at all
const RUN = /(?<![\d])\+?\(?\d[\d \t().\-]{5,}\d(?![\d])/g;
const GREETING = new RegExp(`(?:^|"|${NL})[ \\t]*(?:hi|hello|hey|hiya|dear|good\\s+(?:morning|afternoon|evening))[,\\t ]+(?:(?:mr|mrs|ms|miss|mx|dr)\\.?\\s+)?([\\p{L}][\\p{L}'’-]*)(?=[ \\t]*(?:[,.!?:;]|${NL}|["\\]})]|$))`, "giud");
const NAME_FIELD = new RegExp(`(?:^|"|${NL})[ \\t]*(?:full\\s+name|name|candidate|applicant|from)[ \\t]*:[ \\t]*((?:(?!${NL})[^\\n\\r])*)`, "giud");
const SIGN_WORDS = "(?:thanks|thank\\s+you|regards|kind\\s+regards|best\\s+regards|best\\s+wishes|best(?=[ \\t]*[,\\n\\\\])|cheers|sincerely|yours\\s+sincerely|yours\\s+faithfully)";
const NAME_END = `(?=[ \\t]*(?:[.!][ \\t]|[.!,;]?[ \\t]*(?:${NL}|["\\]})]|$)))`; // the name ends the body: a line end, or a full stop / ! and then more text
const SIGN_OFF = new RegExp(`(?:^|"|${NL})[ \\t]*${SIGN_WORDS}(?:[ \\t]*[,!.]?[ \\t]*${NL}[ \\t]*|[ \\t]*[,!.][ \\t]*|[ \\t]+)([\\p{L}][\\p{L}'’-]*)${NAME_END}`, "giud");
const SIGN_OFF_INLINE = new RegExp(`(?<=[.!?]["')\\]]?[ \\t]+)${SIGN_WORDS}[ \\t]*,[ \\t]*([\\p{L}][\\p{L}'’-]*)${NAME_END}`, "giud"); // "Please call tomorrow. Thanks, Will."

export function compileMasker(input: OwnFacts | OwnFacts[]): Masker {
  const sets = Array.isArray(input) ? input : [input];
  const emails = new Set<string>(), linkedin = new Set<string>(), links = new Set<string>(), nat = new Set<string>(), tails = new Set<string>(), parts = new Set<string>();
  const byFirst = new Map<string, string[][]>(); let maxPhone = 0;
  for (const f of sets) {
    const e = normaliseFact("email", f.email ?? ""); if (e.includes("@")) emails.add(e);
    for (const [k, v] of [["linkedin", f.linkedin], ["github", f.github], ["website", f.website]] as const) { const c = normaliseFact(k, v ?? ""); if (c.length >= 4) (k === "linkedin" ? linkedin : links).add(c); }
    const p = digitsOf(f.phone ?? ""); if (p.length >= 7) { const n = natl(p); nat.add(n); maxPhone = Math.max(maxPhone, p.length); for (let i = 0; n.length - i >= 7; i++) tails.add(n.slice(i)); }
    const words = normaliseFact("name", f.name ?? "").split(" ").map((w) => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "")).filter(Boolean); // "Jr." -> "jr"
    for (const ws of [words, words.length >= 3 && SUFFIX.has(words[words.length - 1]) ? words.slice(0, -1) : null]) if (ws && ws.length >= 2) { const l = byFirst.get(ws[0]) ?? []; l.push(ws); byFirst.set(ws[0], l); }
    for (const w of words) { const x = letters(w); if (x.length >= 2 && !NAME_PARTICLES.has(x)) parts.add(x); }
  }
  for (const l of byFirst.values()) l.sort((x, y) => y.length - x.length); // the longest saved name first
  const none = !emails.size && !linkedin.size && !links.size && !nat.size && !byFirst.size && !parts.size;
  const samePhone = (d: string) => { const n = natl(d); if (d.length < 7) return false; if (tails.has(n)) return true; for (let i = 0; n.length - i >= 7; i++) if (nat.has(n.slice(i))) return true; return false; };

  function mask(text: string, o: { context?: boolean } = {}): string {
    if (none || !text) return text;
    const spans: Span[] = [];
    if (emails.size) for (const m of text.matchAll(EMAIL)) if (emails.has(m[0].toLowerCase())) spans.push({ a: m.index!, b: m.index! + m[0].length, r: "[email]" });
    if (links.size || linkedin.size) for (const m of text.matchAll(LINK)) {
      const host = m[1].toLowerCase(), path = m[3] ? (m[2] ?? "") : (m[2] ?? "").replace(/[.,;:!?]+$/, ""), tail = m[3] ?? m[2] ?? "", whole = m.index! + m[0].length - (tail.length - tail.replace(/[.,;:!?]+$/, "").length); // the whole link, without sentence punctuation after it
      let hit: "[link]" | "[linkedin]" | null = null, cand = host;
      const segs = path.split("/").filter((x, i) => i > 0 || x !== ""); // "/a/b" -> ["a","b"]
      for (let k = segs.length; k >= 0 && !hit; k--) { cand = [host, ...segs.slice(0, k)].join("/").toLowerCase(); if (linkedin.has(cand)) hit = "[linkedin]"; else if (links.has(cand)) hit = "[link]"; }
      if (hit) spans.push({ a: m.index!, b: whole, r: hit });
    }
    if (nat.size) for (const m of text.matchAll(RUN)) { // every occurrence in a run of digit groups; a window is grown only to the longest saved number + 6 digits, so the scan is linear
      const g = m[0].split(/([ \t().\-]+)/), off: number[] = []; let pos = m.index!; for (const x of g) { off.push(pos); pos += x.length; }
      let a = 0;
      while (a < g.length) {
        let acc = "", hit = -1;
        for (let b = a; b < g.length; b += 2) {
          if (!(g[b] === "0" && /\($/.test(g[b - 1] ?? "") && /^\)/.test(g[b + 1] ?? ""))) acc += g[b].replace(/\D/g, "");
          if (acc.length > maxPhone + 6 && b > a) break;
          if (samePhone(acc.replace(/^00/, ""))) { hit = b; break; }
        }
        if (hit >= 0) { spans.push({ a: off[a], b: off[hit] + g[hit].length, r: "[phone]" }); a = hit + 2; } else a += 2;
      }
    }
    if (byFirst.size || (o.context && parts.size)) {
      const toks: { w: string; a: number; b: number }[] = []; for (const m of text.matchAll(TOKEN)) toks.push({ w: m[0].toLowerCase(), a: m.index!, b: m.index! + m[0].length });
      const okBefore = (a: number) => !(a > 0 && (/[@_/-]/.test(text[a - 1]) || (text[a - 1] === "." && a > 1 && /[\p{L}\p{N}]/u.test(text[a - 2]))));
      const okAfter = (b: number) => !(b < text.length && (/[@_/]/.test(text[b]) || (text[b] === "-" && /\p{L}/u.test(text[b + 1] ?? "")) || (text[b] === "." && /[\p{L}\p{N}]/u.test(text[b + 1] ?? ""))));
      for (let i = 0; i < toks.length; i++) { // the confirmed full name (two words or more), anywhere, any case and spacing
        const cands = byFirst.get(toks[i].w); if (!cands) continue;
        for (const words of cands) {
          let ok = i + words.length <= toks.length;
          for (let k = 0; ok && k < words.length; k++) { if (toks[i + k].w !== words[k]) ok = false; else if (k > 0 && !/^\s+$/.test(text.slice(toks[i + k - 1].b, toks[i + k].a))) ok = false; }
          let end = i + words.length - 1;
          if (ok && okBefore(toks[i].a) && okAfter(toks[end].b)) {
            const nx = toks[end + 1]; if (nx && SUFFIX.has(nx.w) && /^,?\s+$/.test(text.slice(toks[end].b, nx.a))) end++; // "Will Young Jr." / "Will Young, Sr.": the suffix goes with the name
            spans.push({ a: toks[i].a, b: toks[end].b, r: "[name]" }); break;
          }
        }
      }
      if (o.context && parts.size) {
        // A single part of the name (Will, Rose, Young, May...) is also a common word, a longer word or someone else's name: it is masked ONLY as a COMPLETE token in a clear personal context: a greeting
        // at the start of a line, a name field whose WHOLE value is the person's own name, or a sign-off at the start of a line with the name ending the line. Never on punctuation before it alone.
        for (const re of [GREETING, SIGN_OFF, SIGN_OFF_INLINE]) for (const m of text.matchAll(re)) { const [a, b] = (m as RegExpMatchArray & { indices: [number, number][] }).indices[1]; if (parts.has(letters(m[1]))) spans.push({ a, b, r: "[name]" }); }
        for (const m of text.matchAll(NAME_FIELD)) {
          const [a, b] = (m as RegExpMatchArray & { indices: [number, number][] }).indices[1], v = m[1].replace(/\s+$/, ""), t = v.replace(/[.,;]$/, "").split(/\s+/).filter(Boolean);
          if (t.length && t.every((x) => parts.has(letters(x)) && !/[@/_]/.test(x))) spans.push({ a, b: a + v.length - (v.length - v.replace(/[.,;]$/, "").length), r: "[name]" }); void b;
        }
      }
    }
    if (!spans.length) return text;
    spans.sort((x, y) => (y.b - y.a) - (x.b - x.a) || x.a - y.a); // longest first
    const used = new Uint8Array(text.length + 1), kept: Span[] = [];
    for (const s of spans) { let free = true; for (let i = s.a; i < s.b; i++) if (used[i]) { free = false; break; } if (free) { kept.push(s); used.fill(1, s.a, s.b); } }
    kept.sort((x, y) => x.a - y.a);
    let out = "", at = 0; for (const s of kept) { out += text.slice(at, s.a) + s.r; at = s.b; } return out + text.slice(at);
  }
  return { mask };
}
// One compiled masker per distinct list of values, kept for the life of the app (a few at a time): consecutive model calls reuse it instead of compiling again.
const compiled = new Map<string, Masker>(); export let compileCount = 0;
export function compileMaskerCached(input: OwnFacts | OwnFacts[]): Masker {
  const sets = (Array.isArray(input) ? input : [input]).filter((x) => Object.values(x).some(Boolean)), key = JSON.stringify(sets);
  let m = compiled.get(key); if (m) { compiled.delete(key); compiled.set(key, m); return m; }
  m = compileMasker(sets); compileCount++; compiled.set(key, m); while (compiled.size > 4) compiled.delete(compiled.keys().next().value as string); return m;
}
export const maskOwnFacts = (text: string, f: OwnFacts | OwnFacts[], o: { context?: boolean } = {}): string => compileMasker(f).mask(text, o);
// Links only (GitHub, website; or LinkedIn with mark "[linkedin]").
export const maskOwnLinks = (text: string, links: (string | undefined)[], mark = "[link]"): string => compileMasker(links.map((l) => (mark === "[linkedin]" ? { linkedin: l } : { website: l }))).mask(text);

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
