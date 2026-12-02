// Small shared pieces of the app's UI, built on the Astryx design system (Neutral theme). The primitives at the bottom wrap Astryx components; the drawn pieces (icons, rings, marks) are the app's own, painted with Astryx tokens (app.css). No inline styles but those React sets through the style object (the page's content policy forbids style attributes in markup).
import { useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode } from "react";
import type { UiJobRow, UiMessage } from "../shared/contract.ts";
import { TAKE_MARK } from "./jobs-messages.ts";
import { useCountUp } from "./motion.ts";
import { Banner as ABanner } from "@astryxdesign/core/Banner";
import { Button as AButton } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { Heading } from "@astryxdesign/core/Heading";
import { HStack } from "@astryxdesign/core/HStack";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Selector } from "@astryxdesign/core/Selector";
import { Switch as ASwitch } from "@astryxdesign/core/Switch";
import { Text } from "@astryxdesign/core/Text";
import { TextArea as ATextArea } from "@astryxdesign/core/TextArea";
import { TextInput } from "@astryxdesign/core/TextInput";
import { VStack } from "@astryxdesign/core/VStack";

type IconName = "lock" | "close" | "bell" | "doc" | "power" | "send" | "chart" | "database" | "chat" | "search" | "chevron" | "compose" | "plus" | "clock" | "user" | "gear" | "check" | "warn" | "info" | "mic" | "arrow" | "shield" | "copy" | "minus" | "pencil" | "refresh" | "link" | "sun" | "contrast";
const PATHS: Record<IconName, ReactNode> = {
  lock: <><rect x="5.5" y="10.5" width="13" height="9" rx="2" /><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5" /></>,
  close: <path d="M6.5 6.5l11 11M17.5 6.5l-11 11" />,
  bell: <><path d="M6 16v-5a6 6 0 0 1 12 0v5l1.5 2h-15z" /><path d="M10 20.5a2 2 0 0 0 4 0" /></>,
  doc: <><path d="M7 3.5h7l4 4V20a.5.5 0 0 1-.5.5h-10.5A.5.5 0 0 1 6.5 20V4a.5.5 0 0 1 .5-.5z" /><path d="M14 3.5V8h4M9 12.5h6M9 16h6" /></>,
  power: <><path d="M12 4v8" /><path d="M7.5 6.8a7 7 0 1 0 9 0" /></>,
  send: <><path d="M20 4 10 14" /><path d="M20 4l-6.5 16-3.5-6-6-3.5z" /></>,
  chart: <path d="M5 20V10M12 20V4M19 20v-7" />,
  database: <><ellipse cx="12" cy="6" rx="7" ry="2.5" /><path d="M5 6v6c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5V6M5 12v6c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5v-6" /></>,
  chat: <path d="M5 6.5A2.5 2.5 0 0 1 7.5 4h9A2.5 2.5 0 0 1 19 6.5v6a2.5 2.5 0 0 1-2.5 2.5H11l-4 4v-4h-.5A2.5 2.5 0 0 1 5 12.5z" />,
  search: <><circle cx="11" cy="11" r="6" /><path d="m20 20-4.2-4.2" /></>,
  chevron: <path d="m6 9.5 6 6 6-6" />,
  compose: <><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" /><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" /></>,
  plus: <path d="M12 5v14M5 12h14" />, clock: <><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></>, user: <><circle cx="12" cy="8.5" r="3.5" /><path d="M5 19c.8-3.4 3.6-5 7-5s6.2 1.6 7 5" /></>,
  gear: <><circle cx="12" cy="12" r="3" /><path d="M12 3.5v2.2M12 18.3v2.2M3.5 12h2.2M18.3 12h2.2M6 6l1.6 1.6M16.4 16.4 18 18M18 6l-1.6 1.6M7.6 16.4 6 18" /></>,
  shield: <><path d="M12 3.5 5 6v5.5c0 4.2 2.8 7.4 7 9 4.2-1.6 7-4.8 7-9V6z" /><path d="m9 12 2.2 2.2L15.5 10" /></>, copy: <><rect x="8.5" y="8.5" width="11" height="11" rx="2.5" /><path d="M15.5 8.5V6.5A2.5 2.5 0 0 0 13 4H6.5A2.5 2.5 0 0 0 4 6.5V13a2.5 2.5 0 0 0 2.5 2.5h2" /></>, minus: <path d="M6 12h12" />,
  pencil: <><path d="M4 20l1-4L16.5 4.5a2 2 0 0 1 3 3L8 19z" /><path d="m14.5 6.5 3 3" /></>, refresh: <><path d="M19.5 12a7.5 7.5 0 1 1-2.3-5.4" /><path d="M19.5 4.5V8.5h-4" /></>, link: <><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7L11.8 6.5" /><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1.2-1.2" /></>,
  contrast: <><circle cx="12" cy="12" r="8.5" /><path d="M12 3.5a8.5 8.5 0 0 1 0 17z" fill="currentColor" stroke="none" /></>,
  sun: <><circle cx="12" cy="12" r="3.6" /><path d="M12 3.5v2M12 18.5v2M3.5 12h2M18.5 12h2M6 6l1.4 1.4M16.6 16.6 18 18M18 6l-1.4 1.4M7.4 16.6 6 18" /></>,
  mic: <><rect x="9" y="3.5" width="6" height="11" rx="3" /><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v2.5" /></>,
  arrow: <path d="M12 19V6M6.5 11.5 12 6l5.5 5.5" />, check: <path d="m5 12.5 4.5 4.5L19 7.5" />, warn: <><path d="M12 4 3.5 19h17z" /><path d="M12 10v4M12 16.8v.2" /></>, info: <><circle cx="12" cy="12" r="8.5" /><path d="M12 11v5M12 8v.2" /></>,
};
export function Icon({ name }: { name: IconName }) { return <svg className="icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">{PATHS[name]}</svg>; }

// The Truefit mark: a fit ring with a tick. Drawn once, used in the sidebar, onboarding and the About section.
export function BrandMark({ size = 20 }: { size?: number }) {
  return (
    <svg className="mark" width={size} height={size} viewBox="0 0 48 48" aria-hidden="true" focusable="false">
      <circle cx="24" cy="24" r="17" fill="none" className="mark-track" strokeWidth="6" />
      <path d="M24 7a17 17 0 1 1-16.3 12.3" fill="none" className="mark-arc" strokeWidth="6" strokeLinecap="round" />
      <path d="M17 24.5l5 5 9-10" fill="none" className="mark-tick" strokeWidth="4.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

// The skills fit: a ring that fills to the percentage. The number is real text (tabular figures), the ring is its picture; the arc length is an SVG attribute (no inline style).
// `large` is the job page's ring; the small one (92 px) is for anywhere else. A fit that is unknown or unavailable shows an empty ring and a dash, never 0%.
export function FitRing({ fit, large, animate, label = "Skills fit" }: { fit: number | null; large?: boolean; animate?: boolean | "quick"; label?: string }) {
  const size = large ? 128 : 92, sw = large ? 8 : 7, r = (size - sw) / 2, c = 2 * Math.PI * r, v = Math.max(0, Math.min(100, fit ?? 0)), mid = size / 2, shown = useCountUp(v, !!animate && fit !== null, animate === "quick" ? 0.4 : large ? 0.8 : 0.7);
  return (
    <div className={`fitring${large ? " fitring-lg" : ""}`} data-testid="fit-ring">
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={fit === null ? `${label} unknown` : `${label} ${v}%`}>
        <circle cx={mid} cy={mid} r={r} fill="none" className="fitring-track" strokeWidth={sw} />
        {fit !== null && <circle cx={mid} cy={mid} r={r} fill="none" className="fitring-arc" strokeWidth={sw} strokeLinecap="round" strokeDasharray={`${(c * shown) / 100} ${c}`} transform={`rotate(-90 ${mid} ${mid})`} />}
      </svg>
      <span className="fitring-num" aria-hidden="true">{fit === null ? "–" : <>{shown}<small>%</small></>}</span>
    </div>
  );
}

// A small drawn mark for a job in a list. Shape carries the meaning as well as colour: blocked = a line through a ring, unclear = a half-filled ring, needs you = a dashed ring with a pause,
// working = a ring that turns, ok = nothing. It is a named image, so a screen reader hears the same word the sighted user reads.
export type MarkKind = "blocked" | "unclear" | "wait" | "none" | "ok";
export function JobMark({ kind, label, size = 20 }: { kind: MarkKind; label: string; size?: number }) {
  if (kind === "ok") return <span className="vmark vmark-ok" aria-hidden="true" />;
  return (
    <svg className={`vmark vmark-${kind}`} width={size} height={size} viewBox="0 0 24 24" role="img" aria-label={label} fill="none" strokeLinecap="round" strokeLinejoin="round">
      {kind === "unclear" && <><circle cx="12" cy="12" r="9.25" stroke="currentColor" strokeWidth="1.6" /><path d="M12 2.75a9.25 9.25 0 0 1 0 18.5z" fill="currentColor" stroke="none" /></>}
      {kind === "blocked" && <><circle cx="12" cy="12" r="9.25" stroke="currentColor" strokeWidth="1.6" /><path d="M8 12h8" stroke="currentColor" strokeWidth="1.6" /></>}
      {kind === "wait" && <><circle cx="12" cy="12" r="9.25" stroke="currentColor" strokeWidth="1.6" strokeDasharray="3 3.2" /><path d="M10 9v6M14 9v6" stroke="currentColor" strokeWidth="1.8" /></>}
      {kind === "none" && <><circle cx="12" cy="12" r="9.25" stroke="currentColor" strokeWidth="1.6" className="vm-track" /><path d="M12 2.75a9.25 9.25 0 0 1 9.25 9.25" stroke="currentColor" strokeWidth="1.8" className="vm-spin" /></>}
    </svg>
  );
}

// ONE marker per job: a job that needs you or is still working says so; otherwise "Can you take it" (blocked or unclear; nothing when it is fine). There is no verdict.
export const markOf = (j: { analysed: boolean; take: "ok" | "unclear" | "blocked" | "unavailable" | "pending" | null; needsYou: boolean }): { kind: MarkKind; label: string } =>
  j.take === "pending" ? { kind: "none", label: TAKE_MARK.pending } : j.needsYou ? { kind: "wait", label: "Needs you" } : !j.analysed ? { kind: "none", label: "Working" } : j.take === "blocked" ? { kind: "blocked", label: TAKE_MARK.blocked } : j.take === "unclear" ? { kind: "unclear", label: TAKE_MARK.unclear } : { kind: "ok", label: "" };
// One job as a row: its marker, its title, and its skills fit on the right (a dash when it is unknown). The marker is the named image; the number is decoration for the eye (aria-hidden), so nothing is read twice.
export function JobRowButton({ row, selected, onOpen, testId = "job-row", className }: { row: UiJobRow; selected?: boolean; onOpen: (id: string) => void; testId?: string; className?: string }) {
  const m = markOf(row);
  return (
    <button type="button" className={cx("job-row", selected && "selected", className)} onClick={() => onOpen(row.id)} aria-current={selected ? "true" : undefined} data-testid={testId}>
      <JobMark kind={m.kind} label={m.label} /><span className="job-text"><span className="job-title">{row.title}</span></span><span className="job-side" aria-hidden="true">{row.analysed && row.take !== "pending" && <span className="job-fit">{row.fit ?? "–"}</span>}{m.label && <span className="job-sub">{m.label}</span>}</span>
    </button>
  );
}

// The working indicator: the Truefit ring with one arc that travels round it and breathes, while Claude is busy. It claims no progress (it only says "working"). Under reduced motion it stands still and pulses gently.
export function WorkingRing({ size = 40 }: { size?: number }) {
  return (
    <svg className="workring" width={size} height={size} viewBox="0 0 48 48" aria-hidden="true" focusable="false">
      <circle cx="24" cy="24" r="17" fill="none" className="workring-track" strokeWidth="6" />
      <circle cx="24" cy="24" r="17" fill="none" className="workring-arc" strokeWidth="6" strokeLinecap="round" pathLength="100" />
    </svg>
  );
}


// ---------- the primitives: every screen builds from these. They are thin wrappers over Astryx components (the app keeps its own prop names, so call sites stay small); spacing comes from Astryx's steps ----------
type Gap = 4 | 8 | 12 | 16 | 24 | 32;
const STEP: Record<Gap, 1 | 2 | 3 | 4 | 6 | 8> = { 4: 1, 8: 2, 12: 3, 16: 4, 24: 6, 32: 8 };
export const cx = (...c: (string | false | undefined)[]) => c.filter(Boolean).join(" ");
export const Stack = ({ gap = 16, className, children }: { gap?: Gap; className?: string; children: ReactNode }) => <VStack gap={STEP[gap]} className={className}>{children}</VStack>;

// Astryx takes a button's words in `label` (a string); the app's call sites pass them as children (sometimes several pieces: "Switch to ", "ChatGPT"). Anything that is not text (a small dot) rides along as the visible content.
const textOf = (c: ReactNode): string => (typeof c === "string" || typeof c === "number" ? String(c) : Array.isArray(c) ? c.map(textOf).join("") : "");
const hasNode = (c: ReactNode): boolean => (Array.isArray(c) ? c.some(hasNode) : c !== null && c !== undefined && c !== false && typeof c === "object");
type ButtonProps = { endIcon?: ReactNode; kind?: "primary" | "secondary" | "danger" | "ghost"; children: ReactNode; onClick?: () => void; disabled?: boolean; type?: "button" | "submit"; role?: "tab"; id?: string; className?: string; "data-testid"?: string; "aria-pressed"?: boolean; "aria-selected"?: boolean; "aria-label"?: string };
export const Button = ({ kind = "secondary", children, disabled, endIcon, ...p }: ButtonProps) =>
  <AButton label={p["aria-label"] ?? textOf(children)} variant={kind === "danger" ? "destructive" : kind} isDisabled={disabled} {...({ disabled, endContent: endIcon } as object)} {...p}>{hasNode(children) ? children : undefined}</AButton>;

// A message from the approved catalogue: its tone (icon and colour, never colour alone), title, text, its buttons, and the technical details behind an expander.
export function Banner({ message, onAction, handled, busy }: { message: UiMessage; onAction: (id: string) => void; handled: (id: string) => boolean; busy?: boolean }) {
  const status = message.tone === "ok" ? "success" : message.tone === "info" ? "info" : message.tone === "error" ? "error" : "warning";
  const buttons = message.actions.filter((a) => handled(a.id));
  return (
    <ABanner status={status} title={message.title} description={message.body} collapsible={false} role={message.tone === "error" ? "alert" : "status"} data-testid="banner" data-message={message.id}
      endContent={buttons.length > 0 ? <HStack gap={2}>{buttons.map((a, i) => <Button key={a.id} kind={i === 0 ? "primary" : "secondary"} disabled={busy} onClick={() => onAction(a.id)}>{a.label}</Button>)}</HStack> : undefined}>
      {message.details ? <details className="details"><summary>Details</summary><pre>{message.details}</pre></details> : undefined}
    </ABanner>
  );
}

// A page message that is not from the catalogue (a note or a list the page builds itself): the same Astryx banner, with its own content.
export const Notice = ({ status, title, role, testid, children }: { status: "info" | "warning" | "error" | "success"; title?: ReactNode; role: "status" | "alert"; testid: string; children: ReactNode }) =>
  <ABanner status={status} title={title ?? children} collapsible={false} role={role} data-testid={testid}>{title ? children : undefined}</ABanner>;

// A text box with its label above and an optional hint or error below. The label is tied to the box, so the accessible name never changes.
export function Field({ id, label, value, onChange, type = "text", hint, error, narrow, placeholder, autoComplete = "off", spellCheck, min, max, disabled, srOnlyLabel }: { id: string; label: string; value: string | number; onChange: (v: string) => void; type?: string; hint?: string; error?: string | null; narrow?: boolean; srOnlyLabel?: boolean; placeholder?: string; autoComplete?: string; spellCheck?: boolean; min?: number; max?: number; disabled?: boolean }) {
  const numeric = type === "number";
  return <TextInput id={id} label={label} isLabelHidden={srOnlyLabel} value={String(value)} onChange={onChange} type={(numeric ? "text" : type) as "text"} inputMode={numeric ? "numeric" : undefined} description={hint} status={error ? { type: "error", message: error } : undefined}
    width={narrow ? 120 : undefined} placeholder={placeholder} autoComplete={autoComplete} hasSpellCheck={spellCheck} isDisabled={disabled} data-min={min} data-max={max} />;
}
export function TextAreaField({ id, label, value, onChange, rows = 3, placeholder, hint, srOnlyLabel, disabled }: { id: string; label: string; value: string; onChange: (v: string) => void; rows?: number; placeholder?: string; hint?: string; srOnlyLabel?: boolean; disabled?: boolean }) {
  return <ATextArea id={id} label={label} isLabelHidden={srOnlyLabel} value={value} onChange={onChange} rows={rows} placeholder={placeholder} description={hint} isDisabled={disabled} />;
}
// A drop-down (Astryx Selector: a combobox button and a listbox under it). The native menu is never used, so it matches the app in light and dark.
export function Select({ id, value, onChange, options, label }: { id: string; value: string; onChange: (v: string) => void; options: { value: string; label: string }[]; label?: string }) {
  return <Selector id={id} label={label ?? ""} isLabelHidden value={value} options={options} onChange={(v) => { if (v !== null && v !== value) onChange(v); }} />;
}
export function SelectField({ id, label, value, onChange, options, srOnlyLabel }: { id: string; label: string; value: string; onChange: (v: string) => void; options: { value: string; label: string }[]; srOnlyLabel?: boolean }) {
  return <Selector id={id} label={label} isLabelHidden={srOnlyLabel} value={value} options={options} onChange={(v) => { if (v !== null && v !== value) onChange(v); }} />;
}
export const Checkbox = ({ id, label, checked, onChange }: { id: string; label: string; checked: boolean; onChange: (v: boolean) => void }) => <CheckboxInput id={id} label={label} value={checked} onChange={onChange} />;
// A list of short values typed into one box: Enter or a comma turns the text into a chip, Backspace in an empty box removes the last chip, and each chip has its own remove button.
// The box keeps its raw text while you type, so commas and spaces are never stripped; a pasted "a, b" becomes two chips; leaving the box adds whatever is left.
export function TagInput({ id, label, values, onChange, placeholder, hint, listLabel, removeLabel }: { id: string; label: string; values: string[]; onChange: (v: string[]) => void; placeholder?: string; hint?: string; listLabel: string; removeLabel: (value: string) => string }) {
  const [text, setText] = useState("");
  const has = (list: string[], v: string) => list.some((x) => x.toLowerCase() === v.toLowerCase());
  const add = (parts: string[]) => { const next = [...values]; for (const p of parts.map((x) => x.trim()).filter(Boolean)) if (!has(next, p)) next.push(p); if (next.length !== values.length) onChange(next); };
  const typed = (v: string) => { if (!v.includes(",")) { setText(v); return; } const parts = v.split(","); setText(parts.pop() ?? ""); add(parts); };
  const key = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") { e.preventDefault(); if (text.trim()) { add([text]); setText(""); } }
    else if (e.key === "Backspace" && text === "" && values.length) onChange(values.slice(0, -1));
  };
  return <VStack gap={2}>
    <TextInput id={id} label={label} value={text} onChange={typed} onKeyDown={key} placeholder={values.length ? undefined : placeholder} description={hint} autoComplete="off" onBlur={() => { if (text.trim()) { add([text]); setText(""); } }} />
    {values.length > 0 && <ul className="tag-list-below" aria-label={listLabel}>{values.map((v) => <li key={v}><Text type="supporting" color="primary">{v}</Text><IconButton label={removeLabel(v)} variant="ghost" size="sm" icon={<Icon name="close" />} onClick={() => onChange(values.filter((x) => x !== v))} /></li>)}</ul>}
  </VStack>;
}
// A set of options to switch on and off, shown as a row of chips. Each chip is a real checkbox inside a labelled group, so keyboard and screen-reader use is the same as for any checkbox.
export function ChipChoices({ legend, options, selected, onChange, idPrefix }: { legend: string; options: { value: string; label: string }[]; selected: string[]; onChange: (v: string[]) => void; idPrefix: string }) {
  return <fieldset className="chip-choices"><legend className="label">{legend}</legend>
    <HStack gap={2} wrap="wrap">{options.map((o) => <label key={o.value} className="opt" htmlFor={`${idPrefix}-${o.value}`}><input id={`${idPrefix}-${o.value}`} type="checkbox" className="sr-only" checked={selected.includes(o.value)} onChange={(e) => onChange(e.target.checked ? [...selected, o.value] : selected.filter((x) => x !== o.value))} /><span>{o.label}</span></label>)}</HStack>
  </fieldset>;
}
// A yes/no setting as a toggle switch (still a real checkbox underneath, with the switch role).
export const Switch = ({ label, checked, onChange }: { id?: string; label: string; checked: boolean; onChange: (v: boolean) => void }) =>
  <ASwitch label={label} value={checked} onChange={onChange} labelPosition="start" labelSpacing="spread" />;
// A surface for settings: rows with a hairline between them (SettingsCard), each row one setting with its name and a note on the left and its control on the right.
export const SettingsCard = ({ children }: { children: ReactNode }) => <Card padding={0} className="set-card">{children}</Card>;
export const SettingRow = ({ id, title, note, stack, children }: { id?: string; title: string; note?: string; stack?: boolean; children: ReactNode }) => (
  <div className={cx("set-row", stack && "set-stack")}><VStack gap={0.5} className="set-text">{id ? <Text as="label" type="label" id={`${id}-name`}>{title}</Text> : <Heading level={3}>{title}</Heading>}{note && <Text type="supporting">{note}</Text>}</VStack><div className="set-control">{children}</div></div>
);

// The bare controls, for places where the label already sits somewhere else (a settings row, a month and year pair, a typed-phrase box): they only draw the box.
export function Input({ id, value, onChange, type = "text", narrow, placeholder, min, max, ariaLabel, autoComplete = "off" }: { id?: string; value: string | number; onChange: (v: string) => void; type?: string; narrow?: boolean; placeholder?: string; min?: number; max?: number; ariaLabel?: string; autoComplete?: string }) {
  const numeric = type === "number";
  return <TextInput id={id} label={ariaLabel ?? placeholder ?? ""} isLabelHidden value={String(value)} onChange={onChange} type={(numeric ? "text" : type) as "text"} inputMode={numeric ? "numeric" : undefined} width={narrow ? 96 : "100%"} placeholder={placeholder} autoComplete={autoComplete} data-min={min} data-max={max} />;
}
export const TextArea = ({ onKeyDown, disabled, ...p }: { id?: string; value: string; onChange: (v: string) => void; rows?: number; ariaLabel?: string; placeholder?: string; onKeyDown?: (e: ReactKeyboardEvent) => void; disabled?: boolean }) =>
  <ATextArea id={p.id} label={p.ariaLabel ?? p.placeholder ?? ""} isLabelHidden value={p.value} onChange={p.onChange} rows={p.rows ?? 3} placeholder={p.placeholder} isDisabled={disabled} {...({ onKeyDown } as object)} />;

// Light, dark or follow the Mac: three real radio buttons, each with a small drawn picture of the look. Used in Settings and in the first-run guide.
const LookPicture = ({ tone }: { tone: "light" | "dark" }) => <span className={`lp look-${tone}`}><span className="lp-side" /><span className="lp-main"><span className="lp-bar" /><span className="lp-line" /><span className="lp-line lp-short" /><span className="lp-pill" /></span></span>;
export function AppearancePicker({ value, onChange, legend, labels }: { value: string; onChange: (v: "light" | "dark" | "system") => void; legend: string; labels: { light: string; dark: string; system: string } }) {
  return (
    <fieldset className="look-pick" data-testid="appearance"><legend className="sr-only">{legend}</legend>
      {(["light", "dark", "system"] as const).map((k) => (
        <label key={k} className="look-tile"><input type="radio" name="appearance" value={k} checked={value === k} onChange={() => onChange(k)} />
          <span className={`look-frame${k === "system" ? " look-system" : ""}`} aria-hidden="true">{k === "system" ? <><LookPicture tone="light" /><span className="lp-half"><LookPicture tone="dark" /></span></> : <LookPicture tone={k} />}</span>
          <Text type="label" className="look-name">{labels[k]}</Text></label>
      ))}
    </fieldset>
  );
}

// A row of choices where each one shows what it looks or sounds like BEFORE it is chosen (tone of messages, CV accent colour). A real radio group: arrow keys move, the label is read out.
export function ChoiceCards({ legend, name, value, onChange, options, columns }: { legend: string; name: string; value: string; onChange: (v: string) => void; options: { value: string; label: string; preview: ReactNode }[]; columns?: number }) {
  return (
    <fieldset className="choice-cards" data-testid={`choice-${name}`} style={columns ? { gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` } : undefined}><legend className="sr-only">{legend}</legend>
      {options.map((o) => (
        <label key={o.value} className="choice-card"><input type="radio" name={name} value={o.value} checked={value === o.value} onChange={() => onChange(o.value)} />
          <span className="choice-frame"><Text type="label" className="choice-name">{o.label}</Text><span className="choice-preview">{o.preview}</span></span></label>
      ))}
    </fieldset>
  );
}
// The top of a CV in one accent colour (always on white, like the printed page, in light and dark): the name, a rule and a section heading. The CV is a printed page, not part of the app's look, so its colours stay its own.
export const CvSwatch = ({ hex }: { hex: string }) => (
  <span className="cv-swatch" aria-hidden="true" style={{ ["--accent" as string]: hex }}><b>Priya Shah</b><span className="cv-rule" /><span className="cv-head">EXPERIENCE</span><span className="cv-line" /><span className="cv-line short" /></span>
);
