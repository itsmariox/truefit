// My profile as a "DNA" page (phase 2 of the automatic profile builder): one scrolling page, no tabs and no tick-boxes. Review cards first, then the hard facts, the experience as a timeline,
// skills as chips, studies, languages and more, and what the user wants. Every control stays a real, labelled input (quiet until hovered or focused), so keyboard use and
// screen readers work as before. Anything the user ADDS or EDITS is trusted at once; only items imported but not found word for word wait for a look (they show a "needs review" mark).
import { type ReactNode, useState } from "react";
import type { ProfileOverview } from "../shared/contract.ts";
import { PROFILE as T } from "./profile-messages.ts";
import { Rules, type P, type Sec } from "./Profile.tsx";
import { Facts as SeeFacts } from "./ProfileFacts.tsx";
import { Button, Icon } from "./ui.tsx";

const NavButton = ({ id, children }: { id: string; children: ReactNode }) => <button type="button" className="dna-nav-item" onClick={() => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" })}>{children}</button>;
const StatusMark = ({ verified }: { verified: boolean }) => (
  <svg className={`statusmark ${verified ? "statusmark-on" : "statusmark-off"}`} width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" strokeLinecap="round" strokeLinejoin="round">
    {verified ? <><circle cx="12" cy="12" r="11" className="sm-fill" /><path d="m7.2 12.4 3.2 3.2 6.4-6.8" className="sm-tick" strokeWidth="2" /></> : <circle cx="12" cy="12" r="10" className="sm-dash" strokeWidth="1.6" strokeDasharray="3 3.4" />}
  </svg>
);
const Section = ({ id, title, note, children }: { id: string; title: string; note?: string; children: ReactNode }) => <section id={id} className="dna-sec" aria-labelledby={`${id}-h`}><header className="dna-sec-head"><h2 id={`${id}-h`}>{title}</h2>{note && <p className="muted small">{note}</p>}</header>{children}</section>;

function FactField({ id, label, value, onChange, type = "text", mark, wide, required }: { id: string; label: string; value: string; onChange: (v: string) => void; type?: string; mark?: ReactNode; wide?: boolean; required?: boolean }) {
  const [touched, setTouched] = useState(false), miss = !!required && touched && !value.trim();
  return <div className={`q${wide ? " q-wide" : ""}`}><label htmlFor={id}>{label}{mark}</label><input id={id} className="field" type={type} value={value} autoComplete="off" aria-required={required || undefined} aria-describedby={miss ? `${id}-req` : undefined} onBlur={() => setTouched(true)} onChange={(e) => onChange(e.target.value)} />{miss && <span id={`${id}-req`} className="field-hint" data-testid="required-hint">{T.details.required}</span>}</div>;
}
function Facts({ p, edit, unchecked }: Sec & { unchecked: string[] }) {
  const i = p.identity, set = (k: keyof P["identity"]) => (v: string) => edit((d) => { (d.identity as Record<string, string>)[k] = v; });
  const mark = (k: string) => (unchecked.includes(k) ? <span className="check-mark" data-testid="check-mark">{T.dna.checkThis}</span> : null);
  return (
    <div className="facts-card"><p className="facts-lock"><Icon name="lock" />{T.dna.factsNote}</p>
      <div className="facts-grid">
        <FactField id="d-name" label={T.details.name} value={i.name} onChange={set("name")} mark={mark("name")} required />
        <FactField id="d-city" label={T.details.city} value={i.city} onChange={set("city")} required />
        <FactField id="d-country" label={T.details.country} value={i.country} onChange={set("country")} required />
        <FactField id="d-email" type="email" label={T.details.email} value={i.email ?? ""} onChange={set("email")} mark={mark("email")} required />
        <FactField id="d-phone" label={T.details.phone} value={i.phone ?? ""} onChange={set("phone")} mark={mark("phone")} />
        <FactField id="d-li" label={T.details.linkedin} value={i.linkedin ?? ""} onChange={set("linkedin")} mark={mark("linkedin")} />
        <FactField id="d-gh" label={T.details.github} value={i.github ?? ""} onChange={set("github")} />
        <FactField id="d-web" label={T.details.website} value={i.website ?? ""} onChange={set("website")} />
      </div>
      <p className="muted small">{T.details.note}</p>
    </div>
  );
}

export function Dna({ p, edit, importSlot, overview, onCard, view, talk, goEdit }: { goEdit: () => void; p: P; edit: Sec["edit"]; importSlot: ReactNode; overview: ProfileOverview; onCard: (key: string, action: "accept" | "dismiss" | "merge") => void; view: "talk" | "edit"; talk: ReactNode }) {
  const cards = overview.cards;
  const roleIdsOf = (ids: string[]) => [...new Set(ids.map((id) => p.roles.find((r) => r.id === id || r.bullets.some((b) => b.id === id))?.id).filter((x): x is string => !!x))];
  const bullets = p.roles.reduce((n, r) => n + r.bullets.length, 0);
  const X = p.extras ?? { languages: [], certifications: [], projects: [] };
  const facts = [...p.roles, ...p.roles.flatMap((r) => r.bullets), ...p.skills, ...p.education, ...X.languages, ...X.certifications, ...X.projects];
  const verified = facts.filter((f) => f.status === "verified").length, toCheck = facts.length - verified, S = T.dna.stats;
  return (
    <div className="dna">
      <p className="sr-only" data-testid="dna-summary">{T.dna.summary(p.roles.length, bullets, p.skills.length)}</p>
      <section className="dna-stats" aria-label={S.label} data-testid="dna-stats">
        <div><b>{verified}</b><span>{S.verified}</span></div><div><b>{toCheck}</b><span>{S.check}</span></div>
      </section>
      <p className="dna-legend" aria-hidden="true"><span><StatusMark verified />{S.legendVerified}</span><span><StatusMark verified={false} />{S.legendCheck}</span></p>
      {importSlot && <div className="dna-import">{importSlot}</div>}
      {cards.length > 0 && (
        <Section id="dna-review" title={T.dna.review} note={T.dna.reviewNote}>
          <ul className="review-cards">{cards.map((c) => <li key={c.key} className="review-card" data-testid="review-card" data-kind={c.kind}><Icon name="info" /><p>{c.message}</p><div className="row">{c.options.includes("accept") && <Button kind="primary" onClick={() => onCard(c.key, "accept")}>{c.kind === "locked-check" ? T.dna.confirm : T.dna.accept}</Button>}{c.options.includes("merge") && <Button kind="primary" onClick={() => onCard(c.key, "merge")}>{T.dna.merge}</Button>}{c.options.includes("edit") && roleIdsOf(c.factIds ?? []).length > 0 && <Button kind={c.kind === "overlap" ? "primary" : undefined} onClick={goEdit}>{T.dna.editBtn[c.kind] ?? "Edit"}</Button>}{c.options.includes("dismiss") && <Button onClick={() => onCard(c.key, "dismiss")}>{c.kind === "overlap" ? T.dna.keepBoth : T.dna.dismiss}</Button>}</div></li>)}</ul>
        </Section>
      )}
      {view === "talk" && talk}
      <nav className="dna-nav" aria-label={T.dna.navLabel}>
        {cards.length > 0 && <NavButton id="dna-review">{T.dna.review} ({cards.length})</NavButton>}
        <NavButton id="dna-facts">{T.dna.facts}</NavButton>
        {view === "edit" && <><NavButton id="see-experience">{T.dna.experience}</NavButton><NavButton id="see-skills">{T.dna.skills}</NavButton><NavButton id="see-studies">{T.dna.studies}</NavButton><NavButton id="see-languages">{T.see.languages}</NavButton><NavButton id="see-certs">{T.see.certs}</NavButton><NavButton id="see-projects">{T.see.projects}</NavButton></>}
        <NavButton id="dna-wants">{T.dna.wants}</NavButton>
      </nav>
      <Section id="dna-facts" title={T.dna.facts}><Facts p={p} edit={edit} unchecked={overview.unchecked} /></Section>
      {view === "edit" && <SeeFacts p={p} edit={edit} />}
      <Section id="dna-wants" title={T.dna.wants}><div className="dna-card"><Rules p={p} edit={edit} /></div></Section>
    </div>
  );
}
