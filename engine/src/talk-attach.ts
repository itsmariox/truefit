// Talk, attached CVs: STAGING only. Nothing here writes a profile. Each file is read the way an import reads it (the hints, the name and the personal sites, come from the COMPLETE original text; the whole
// text is masked; THEN it is split into sections, so a long CV loses nothing to the 60,000-character prompt cut), each section goes to the Importer, and the answers are merged into a COPY of the stored
// profile. The result is a list of Changes for the person to read, with the file and the section on every new fact. Hard facts, contact details the import would fill in, the log and the CVs' full text
// are all thrown away from the copy; two files that disagree, or say the same thing twice, show up as review cards after Save, never merged in silence.
import { createHash } from "node:crypto";
import { maskCvFull } from "./profile-import.ts";
import { mergeImportV2 } from "./profile-import-v2.ts";
import { reviewCards } from "./profile-review.ts";
import { applyChanges, diffFacts, uiChanges, type Change, type UiChange } from "./talk-changes.ts";
import type { Profile2 } from "./profile-v2.ts";

export const SECTION_CHARS = 12_000;
// A file is at most 200,000 characters (the picker refuses more) and a part is at least about half full, so one file is at most about 34 parts; 48 covers every permitted file. One message reads at most MAX_PARTS parts in all
// (so many files cannot run for ever); anything past that is NAMED in the card, never dropped quietly.
export const MAX_FILES = 6, MAX_SECTIONS_PER_FILE = 48, MAX_PARTS = 120;
export type Section = { text: string; label: string };
const ROLEISH = /\b(?:19|20)\d{2}\s*(?:[-–—]|to)\s*(?:(?:19|20)\d{2}|present|now|current)\b|\bat\s+\S/i;
const HEADING = /^\s*(?:work\s+)?(?:experience|employment|professional\s+experience|career|skills|education|projects|languages|certifications?)\s*:?\s*$/i;
// Splits at a line that starts a job or a section when the current part is at least half full, and always before the part would pass `max`. The job heading the part ended inside is repeated at the top of
// the next part, so the achievements at its start are not orphaned.
export function splitSections(masked: string, max = SECTION_CHARS): Section[] { return planSections(masked, max).sections; }
export function planSections(masked: string, max = SECTION_CHARS): { sections: Section[]; skippedChars: number } {
  const lines = masked.split("\n"), parts: string[][] = [[]]; let size = 0, heading = "";
  for (const line of lines) {
    const startsBlock = ROLEISH.test(line) || HEADING.test(line);
    if (ROLEISH.test(line) && line.length < 200) heading = line;
    if (size >= max * 0.5 && startsBlock && size > 0) { parts.push([]); size = 0; }
    else if (size + line.length + 1 > max && size > 0) { parts.push(heading && line !== heading ? [`(continued) ${heading}`] : []); size = parts.at(-1)![0]?.length ?? 0; }
    let rest = line; while (rest.length > max) { parts.at(-1)!.push(rest.slice(0, max)); parts.push([]); size = 0; rest = rest.slice(max); } // a single line longer than a section
    parts.at(-1)!.push(rest); size += rest.length + 1;
  }
  const all = parts.map((p) => p.join("\n").trim()).filter(Boolean), texts = all.slice(0, MAX_SECTIONS_PER_FILE), skippedChars = all.slice(MAX_SECTIONS_PER_FILE).reduce((n, t) => n + t.length, 0);
  return { sections: texts.map((text, i) => ({ text, label: texts.length > 1 ? `part ${i + 1} of ${texts.length}` : "" })), skippedChars };
}

export type ExtractFn = (section: string, at: { file: string; index: number; of: number }) => Promise<{ ok: true; raw: Record<string, unknown> } | { ok: false }>;
export type StageResult =
  | { status: "cancelled" }
  | { status: "done"; changes: Change[]; view: UiChange[]; notes: string[]; files: string[]; failed: string[]; nothing: boolean; staged: Profile2 };
export async function stageFiles(o: { base: Profile2; files: { name: string; raw: string }[]; now: Date; mask: (t: string) => string; extract: ExtractFn; cancelled?: () => boolean; skipped?: string[] /* files the caller could not read, named with the reason */ }): Promise<StageResult> {
  const at = o.now.toISOString();
  let work: Profile2 = JSON.parse(JSON.stringify(o.base)); const notes: string[] = [...(o.skipped ?? [])], failed: string[] = [], used: string[] = []; let parts = 0;
  for (const f of o.files.slice(0, MAX_FILES)) {
    if (o.cancelled?.()) return { status: "cancelled" };
    const masked = maskCvFull(f.raw, { before: o.mask }); // hints from the complete ORIGINAL; the privacy list applied to the whole; no cut
    if (masked.replace(/\s/g, "").length < 80) { notes.push(`${f.name}: there is not enough readable text in this file.`); continue; }
    const hash = createHash("sha256").update(masked).digest("hex"), same = work.sources.find((s) => s.textHash === hash);
    if (same) { notes.push(`${f.name}: this is the same file as ${same.label.replace(/^CV /, "")}, so it was read once.`); continue; }
    const plan = planSections(masked); let sections = plan.sections; const label = `CV ${f.name.slice(0, 60)}`;
    if (plan.skippedChars) notes.push(`${f.name}: the last ${plan.skippedChars.toLocaleString("en-GB")} characters were not read (the file is too long to read in full).`);
    if (parts + sections.length > MAX_PARTS) { const room = Math.max(0, MAX_PARTS - parts); notes.push(`${f.name}: ${sections.length - room} of its ${sections.length} parts were not read (too much to read in one message). Attach it again on its own to read the rest.`); sections = sections.slice(0, room); if (!sections.length) continue; }
    parts += sections.length; let sourceId: string | null = null, added = 0, found = 0, okSections = 0;
    for (let i = 0; i < sections.length; i++) {
      if (o.cancelled?.()) return { status: "cancelled" };
      const r = await o.extract(sections[i].text, { file: f.name, index: i + 1, of: sections.length });
      if (o.cancelled?.()) return { status: "cancelled" };
      if (!r.ok) { failed.push(`${f.name}${sections[i].label ? `, ${sections[i].label}` : ""}`); continue; }
      okSections++;
      const ids = new Set([...work.facts.roles.flatMap((x) => [x.id, ...x.bullets.map((b) => b.id)]), ...work.facts.skills.map((x) => x.name), ...work.facts.education.map((x) => x.id)]);
      const m = mergeImportV2(work, r.raw, f.raw, { label, now: at, maskedText: masked }); sourceId = m.sourceId;
      const next = m.profile; added += m.added.roles + m.added.bullets + m.added.skills + m.added.education; found += m.upgraded;
      next.locked = JSON.parse(JSON.stringify(o.base.locked)); if (o.base.review.unchecked) next.review.unchecked = [...o.base.review.unchecked]; else delete next.review.unchecked; // hard facts are never filled in from an attachment
      if (sections[i].label) { const tag = (meta: { section?: string }, key: string) => { if (!ids.has(key)) meta.section = sections[i].label; }; for (const x of next.facts.roles) { tag(x.meta, x.id); for (const b of x.bullets) tag(b.meta, b.id); } for (const x of next.facts.skills) tag(x.meta, x.name); for (const x of next.facts.education) tag(x.meta, x.id); }
      work = next;
    }
    if (okSections) used.push(f.name);
    if (sourceId) notes.push(`${f.name}: ${added} new ${added === 1 ? "item" : "items"} found${found ? `, ${found} you already had` : ""}.`);
  }
  work.sources = work.sources.map(({ text: _t, ...s }) => { void _t; return s; }); work.log = o.base.log;
  const changes = diffFacts(o.base, work);
  const before = new Set(reviewCards(o.base, o.now).map((c) => c.key));
  for (const c of reviewCards(work, o.now)) if (!before.has(c.key) && ["contradiction", "duplicate", "overlap"].includes(c.kind)) notes.push(`To look at after saving: ${c.message}`);
  const label = (id: string) => work.sources.find((s) => s.id === id)?.label.replace(/^CV /, "") ?? id;
  const applied = applyChanges(o.base, changes, { now: at }); // exactly what Save will produce: a typed message in the same send is read against THIS
  return { status: "done", changes, view: uiChanges(changes, o.base, label), notes, files: used, failed, nothing: !changes.some((c) => c.kind !== "source"), staged: applied.ok ? applied.profile : o.base };
}
