// Two pickers for My profile and the first-run guide: a searchable multi-select for countries (chips you can remove, quick-add chips) and a searchable single-select for the currency.
// Both are real combobox/listbox widgets: the input has role="combobox", the options have role="option", arrow keys move, Enter picks, Escape closes, and in the country picker
// Backspace on an empty box removes the last chip. The lists come from the engine (profile-countries.ts): names, ISO codes and native names ("ES", "España") all find a country.
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { COUNTRIES, EU_EEA, countryName, currencyForCountry, findCountries, findCurrencies, isCountryCode, CURRENCIES } from "../../../engine/src/profile-countries.ts";
import "./pickers.css";
import { Icon } from "./ui.tsx";

export type PickerWords = {
  search: string; none: string; selected: string; remove: (name: string) => string; add: (name: string) => string; quickLabel: string; yourCountry: string; clear: string;
  results: (n: number) => string;
};
const QUICK = [EU_EEA, "GB", "US", "CA"];

function useListbox(count: number, open: boolean) {
  const [active, setActive] = useState(0), list = useRef<HTMLUListElement>(null);
  useEffect(() => { setActive(0); }, [count]);
  useEffect(() => { if (open) (list.current?.children[active] as HTMLElement | undefined)?.scrollIntoView?.({ block: "nearest" }); }, [open, active]);
  return { active, setActive, list };
}

// ---------- countries ----------
export function CountryPicker({ id, label, value, onChange, ownCountry, words, hint, disabled }: { id: string; label: string; value: string[]; onChange: (v: string[]) => void; ownCountry?: string | null; words: PickerWords; hint?: string; disabled?: boolean }) {
  const [text, setText] = useState(""), [open, setOpen] = useState(false), uid = useId(), box = `${uid}-list`;
  const found = useMemo(() => findCountries(text, 8, value), [text, value]);
  const { active, setActive, list } = useListbox(found.length, open), wrap = useRef<HTMLDivElement>(null), input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!wrap.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", away); return () => document.removeEventListener("mousedown", away);
  }, [open]);
  const add = (code: string) => { if (!value.includes(code)) onChange([...value, code]); setText(""); setOpen(false); input.current?.focus(); };
  const remove = (code: string) => { onChange(value.filter((c) => c !== code)); input.current?.focus(); };
  const key = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === "ArrowDown") { e.preventDefault(); if (!open) setOpen(true); else setActive(Math.min(found.length - 1, active + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); if (open) setActive(Math.max(0, active - 1)); }
    else if (e.key === "Enter") { if (open && found[active]) { e.preventDefault(); add(found[active].code); } else if (text.trim()) e.preventDefault(); }
    else if (e.key === "Escape") { if (open || text) { e.preventDefault(); e.stopPropagation(); setOpen(false); setText(""); } }
    else if (e.key === "Backspace" && text === "" && value.length) { e.preventDefault(); onChange(value.slice(0, -1)); }
    else if (e.key === "Tab") setOpen(false);
  };
  const quick = [...(ownCountry && isCountryCode(ownCountry) ? [ownCountry] : []), ...QUICK].filter((c, i, a) => a.indexOf(c) === i && !value.includes(c));
  const showList = open && text.trim().length > 0;
  return (
    <div className={`field-row picker${disabled ? " picker-disabled" : ""}`} ref={wrap} data-testid="country-picker">
      <label className="label" htmlFor={id}>{label}</label>
      <div className="tagin" onClick={() => input.current?.focus()}>
        {value.length > 0 && <ul className="tag-list" aria-label={words.selected} data-testid="country-chips">{value.map((c) => <li key={c} className="tag" data-code={c}><span>{countryName(c)}</span><button type="button" className="chip-x" aria-label={words.remove(countryName(c))} onClick={() => remove(c)} disabled={disabled}><Icon name="close" /></button></li>)}</ul>}
        <input ref={input} id={id} className="tagin-input" type="text" role="combobox" aria-expanded={showList} aria-controls={box} aria-autocomplete="list" aria-activedescendant={showList && found[active] ? `${uid}-o${active}` : undefined}
          value={text} placeholder={value.length ? undefined : words.search} autoComplete="off" spellCheck={false} disabled={disabled}
          onChange={(e) => { setText(e.target.value); setOpen(true); }} onFocus={() => { if (text) setOpen(true); }} onKeyDown={key} />
      </div>
      {showList && (
        <ul id={box} ref={list} className="select-pop" role="listbox" aria-label={words.search}>
          {found.length === 0 ? <li className="picker-none" role="presentation">{words.none}</li> : found.map((c, i) => (
            <li key={c.code} id={`${uid}-o${i}`} role="option" aria-selected={i === active} className={`select-opt${i === active ? " select-active" : ""}`} onMouseEnter={() => setActive(i)} onMouseDown={(e) => e.preventDefault()} onClick={() => add(c.code)}>
              <span>{c.name}{"native" in c && c.native ? <span className="picker-sub"> · {c.native}</span> : null}</span><span className="picker-sub">{c.code === EU_EEA ? "" : c.code}</span>
            </li>))}
        </ul>)}
      <span className="sr-only" aria-live="polite">{showList ? (found.length ? words.results(found.length) : words.none) : ""}</span>
      {quick.length > 0 && <div className="picker-quick" role="group" aria-label={words.quickLabel}>{quick.map((c) => <button key={c} type="button" className="chip" disabled={disabled} aria-label={words.add(countryName(c))} onClick={() => add(c)} data-testid={`quick-${c === EU_EEA ? "EU" : c}`}>{countryName(c)}{c === ownCountry ? ` (${words.yourCountry})` : ""}</button>)}</div>}
      {hint && <span className="field-hint">{hint}</span>}
    </div>
  );
}

// ---------- currency ----------
const show = (code: string) => { const c = CURRENCIES.find((x) => x.code === code); return c ? `${c.code} · ${c.name}` : code; };
export function CurrencyPicker({ id, label, value, onChange, words, srOnlyLabel }: { id: string; label: string; value: string; onChange: (code: string) => void; words: Pick<PickerWords, "search" | "none" | "results">; srOnlyLabel?: boolean }) {
  const [text, setText] = useState<string | null>(null), [open, setOpen] = useState(false), uid = useId(), box = `${uid}-list`, wrap = useRef<HTMLDivElement>(null);
  const found = useMemo(() => findCurrencies(text ?? "", 8), [text]);
  const { active, setActive, list } = useListbox(found.length, open);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!wrap.current?.contains(e.target as Node)) { setOpen(false); setText(null); } };
    document.addEventListener("mousedown", away); return () => document.removeEventListener("mousedown", away);
  }, [open]);
  const pick = (code: string) => { onChange(code); setText(null); setOpen(false); };
  const key = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === "ArrowDown") { e.preventDefault(); if (!open) setOpen(true); else setActive(Math.min(found.length - 1, active + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); if (open) setActive(Math.max(0, active - 1)); }
    else if (e.key === "Enter") { if (open && found[active]) { e.preventDefault(); pick(found[active].code); } }
    else if (e.key === "Escape") { if (open) { e.preventDefault(); e.stopPropagation(); setOpen(false); setText(null); } }
    else if (e.key === "Tab") { setOpen(false); setText(null); }
  };
  return (
    <div className="field-row picker" ref={wrap} data-testid="currency-picker">
      <label className={srOnlyLabel ? "sr-only" : "label"} htmlFor={id}>{label}</label>
      <input id={id} className="field" type="text" role="combobox" aria-expanded={open} aria-controls={box} aria-autocomplete="list" aria-activedescendant={open && found[active] ? `${uid}-o${active}` : undefined}
        value={text ?? show(value)} placeholder={words.search} autoComplete="off" spellCheck={false}
        onFocus={(e) => { setOpen(true); setText(""); e.currentTarget.select(); }} onChange={(e) => { setText(e.target.value); setOpen(true); }} onKeyDown={key} onBlur={() => { if (!open) setText(null); }} />
      {open && (
        <ul id={box} ref={list} className="select-pop" role="listbox" aria-label={words.search}>
          {found.length === 0 ? <li className="picker-none" role="presentation">{words.none}</li> : found.map((c, i) => (
            <li key={c.code} id={`${uid}-o${i}`} role="option" aria-selected={c.code === value} className={`select-opt${i === active ? " select-active" : ""}`} onMouseEnter={() => setActive(i)} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(c.code)}>
              <span>{c.name}</span><span className="picker-sub">{c.code}</span>
            </li>))}
        </ul>)}
      <span className="sr-only" aria-live="polite">{open ? (found.length ? words.results(found.length) : words.none) : ""}</span>
    </div>
  );
}
export { COUNTRIES, currencyForCountry };
