// "See and edit" (My profile): every fact grouped (Experience as role -> achievements, Skills, Studies, Languages, Certificates, Projects). Hovering OR focusing an item shows Edit and Remove; Edit is inline
// (Done keeps it, Cancel drops it); removing a role first says how many achievements go with it. Items waiting for a look carry a tag. Topic tags are not shown. Changes go through the page's own
// edit() and autosave, exactly like the forms: whatever the person types here is theirs (verified).
import { useEffect, useRef, useState, type ReactNode } from "react";
import { PROFILE as T } from "./profile-messages.ts";
import { YMInputs, dateProblem, isBlank, uid, type P, type Role, type Sec } from "./Profile.tsx";
import { Button, Checkbox, Icon, Input, SelectField, TextAreaField } from "./ui.tsx";

const S = T.see;
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const when = (r: Role) => { const f = (d: { y: number; m: number } | null | "present") => (d === "present" ? "now" : d ? `${MON[(d.m || 1) - 1] ?? ""} ${d.y}`.trim() : ""); const a = f(r.start), b = f(r.end); return a || b ? `${a || "?"} – ${b || "?"}` : S.noDates; };
const LEVELS = ["native", "fluent", "professional", "basic"] as const;

// One item: its words, the "Needs a look" tag, and the Edit and Remove buttons (kept in the page for the keyboard; shown on hover or focus-within by the stylesheet).
function Item({ testId, what, view, editor, editing, onEdit, onRemove, look, extra, children }: { testId: string; what: string; view: ReactNode; editor: ReactNode; editing: boolean; onEdit: () => void; onRemove: () => void; look?: boolean; extra?: ReactNode; children?: ReactNode }) {
  return (
    <li className={`fact${editing ? " fact-editing" : ""}`} data-testid={testId} tabIndex={editing ? undefined : 0} aria-label={editing ? undefined : what}>
      {editing ? editor : (
        <div className="fact-row">
          <div className="fact-main">{view}{look && <span className="mark-review" data-testid="needs-look"><Icon name="info" />{S.needsLook}</span>}{extra}</div>
          <div className="fact-actions">
            <Button onClick={onEdit} aria-label={S.editAria(what)}><Icon name="pencil" />{S.edit}</Button>
            <Button onClick={onRemove} aria-label={S.removeAria(what)}><Icon name="close" />{S.remove}</Button>
          </div>
        </div>
      )}
      {children}
    </li>
  );
}
// An editor opens with focus in its first box, so a keyboard user can type at once (and Tab goes on from there, never back to the Add button).
function useFirstFocus<T extends HTMLElement>() { const ref = useRef<T>(null); useEffect(() => { ref.current?.querySelector<HTMLElement>("input, textarea")?.focus(); }, []); return ref; }
const Done = ({ onDone, onCancel, disabled }: { onDone: () => void; onCancel: () => void; disabled?: boolean }) => <div className="row"><Button kind="primary" onClick={onDone} disabled={disabled}>{S.done}</Button><Button onClick={onCancel}>{S.cancel}</Button></div>;
const Group = ({ id, title, children, add }: { id: string; title: string; children: ReactNode; add: ReactNode }) => <section id={id} className="dna-sec" aria-labelledby={`${id}-h`}><header className="dna-sec-head"><h2 id={`${id}-h`}>{title}</h2></header>{children}<div className="row">{add}</div></section>;

function RoleEditor({ r, onDone, onCancel }: { r: Role; onDone: (r: Role) => void; onCancel: () => void }) {
  const focusRef = useFirstFocus<HTMLDivElement>(), [d, setD] = useState<Role>(r), set = (fn: (x: Role) => void) => setD((c) => { const n = structuredClone(c); fn(n); return n; }), bad = dateProblem(d);
  return (
    <div className="fact-form" data-testid="role-editor" ref={focusRef}>
      <div className="fact-fields"><Input ariaLabel={T.roles.title} placeholder={T.roles.title} value={d.title} onChange={(v) => set((x) => { x.title = v; })} /><Input ariaLabel={T.roles.company} placeholder={T.roles.company} value={d.company} onChange={(v) => set((x) => { x.company = v; })} /><Input ariaLabel={T.roles.location} placeholder={T.roles.location} value={d.location} onChange={(v) => set((x) => { x.location = v; })} /></div>
      <div className="tl-when"><YMInputs id={`fr-${r.id}-s`} label={T.roles.startY} v={d.start} onChange={(v) => set((x) => { x.start = v; })} />{d.end !== "present" && <YMInputs id={`fr-${r.id}-e`} label={T.roles.endY} v={d.end as P["roles"][number]["start"]} onChange={(v) => set((x) => { x.end = v; })} />}
        <Checkbox id={`fr-${r.id}-cur`} label={T.roles.current} checked={d.end === "present"} onChange={(c) => set((x) => { x.end = c ? "present" : null; })} /></div>
      <Checkbox id={`fr-${r.id}-ov`} label={T.rules.ownVenture} checked={!!d.ownVenture} onChange={(c) => set((x) => { if (c) x.ownVenture = true; else delete x.ownVenture; })} />
      <TextAreaField id={`fr-${r.id}-st`} label={T.roles.story} rows={3} value={d.story?.text ?? ""} onChange={(v) => set((x) => { if (!v.trim()) delete x.story; else x.story = { text: v, status: "verified" }; })} />
      {bad && <p role="alert" className="problem small" data-testid="date-problem">{bad}</p>}
      <Done disabled={isBlank(d.title) || isBlank(d.company) || !!bad} onDone={() => onDone({ ...d, title: d.title.trim(), company: d.company.trim(), status: "verified" })} onCancel={onCancel} />
    </div>
  );
}

export function Facts({ p, edit }: Sec) {
  const [editing, setEditing] = useState<string | null>(null), [confirm, setConfirm] = useState<string | null>(null), X = p.extras ?? { languages: [], certifications: [], projects: [] };
  const upd = (fn: (x: NonNullable<P["extras"]>) => void) => edit((d) => { d.extras ??= { languages: [], certifications: [], projects: [] }; fn(d.extras); });
  const stop = () => setEditing(null);
  const addRole = () => { const id = uid("r"); edit((d) => { d.roles.push({ id, title: "", company: "", location: "", start: null, end: "present", status: "verified", bullets: [] }); }); setEditing(id); };
  const addBullet = (ri: number) => { const id = uid("b"); edit((d) => { d.roles[ri].bullets.push({ id, text: "", tags: [], status: "verified" }); }); setEditing(id); };
  // A new row that is cancelled while still blank is taken away again (nothing blank is ever kept or saved).
  const cancelRole = (r: Role) => { if (isBlank(r.title) && isBlank(r.company)) edit((d) => { d.roles = d.roles.filter((x) => x.id !== r.id); }); stop(); };
  return (
    <div className="facts-view" data-testid="facts-view">
      <Group id="see-experience" title={S.experience} add={<Button onClick={addRole} data-testid="add-role">{S.addRole}</Button>}>
        {p.roles.length === 0 && <p className="muted">{S.empty}</p>}
        <ol className="plain fact-list">{p.roles.map((r, ri) => {
          const name = `${r.title || S.untitled} at ${r.company || "…"}`;
          return (
            <Item key={r.id} testId="fact-role" what={name} editing={editing === r.id} look={r.status === "draft"} onEdit={() => setEditing(r.id)}
              onRemove={() => setConfirm(r.id)} extra={r.ownVenture ? <span className="mark-own">{S.ownProject}</span> : null}
              view={<><strong>{r.title || S.untitled}</strong>{r.company ? <span className="muted"> · {r.company}</span> : null}<span className="muted"> · {when(r)}</span><span className="muted small"> · {S.achievements(r.bullets.length)}</span></>}
              editor={<RoleEditor r={r} onCancel={() => cancelRole(r)} onDone={(n) => { edit((d) => { const x = d.roles.find((q) => q.id === r.id); if (x) Object.assign(x, n); }); stop(); }} />}>
              {confirm === r.id && <div className="fact-confirm" role="alert" data-testid="role-confirm"><p>{S.confirmRole(r.bullets.length)}</p><div className="row"><Button kind="danger" onClick={() => { edit((d) => { d.roles = d.roles.filter((x) => x.id !== r.id); }); setConfirm(null); }} data-testid="role-confirm-yes">{S.confirmYes}</Button><Button onClick={() => setConfirm(null)}>{S.confirmNo}</Button></div></div>}
              <ul className="plain fact-sub">{r.bullets.map((b, bi) => (
                <Item key={b.id} testId="fact-bullet" what={b.text.slice(0, 60) || S.bullet} editing={editing === b.id} look={b.status === "draft"} onEdit={() => setEditing(b.id)} onRemove={() => edit((d) => { d.roles[ri].bullets.splice(bi, 1); })}
                  view={<span>{b.text}</span>}
                  editor={<BulletEditor text={b.text} id={b.id} onDone={(t) => { edit((d) => { const x = d.roles[ri]?.bullets.find((q) => q.id === b.id); if (x) { x.text = t; x.status = "verified"; } }); stop(); }} onCancel={() => { if (isBlank(b.text)) edit((d) => { d.roles[ri].bullets = d.roles[ri].bullets.filter((q) => q.id !== b.id); }); stop(); }} />} />
              ))}</ul>
              <div className="row"><Button onClick={() => addBullet(ri)} data-testid="add-bullet">{S.addBullet}</Button></div>
            </Item>
          );
        })}</ol>
      </Group>
      <Group id="see-skills" title={S.skills} add={<Button onClick={() => { const n = "​"; edit((d) => { d.skills.push({ name: n, status: "verified" }); }); setEditing(`s:${n}`); }} data-testid="add-skill">{S.addSkill}</Button>}>
        {p.skills.length === 0 && <p className="muted">{S.empty}</p>}
        <ul className="plain fact-list">{p.skills.map((s, i) => {
          const key = `s:${s.name}`, blank = s.name === "​";
          return <Item key={`${s.name}-${i}`} testId="fact-skill" what={blank ? S.skill : s.name} editing={editing === key} look={s.status === "draft"} onEdit={() => setEditing(key)} onRemove={() => edit((d) => { d.skills.splice(i, 1); })} view={<span>{s.name}</span>}
            editor={<TextEditor label={S.skill} value={blank ? "" : s.name} onCancel={() => { if (blank) edit((d) => { d.skills.splice(i, 1); }); stop(); }} onDone={(v) => { edit((d) => { d.skills[i].name = v; d.skills[i].status = "verified"; }); stop(); }} />} />;
        })}</ul>
      </Group>
      <Group id="see-studies" title={S.studies} add={<Button onClick={() => { const id = uid("e"); edit((d) => { d.education.push({ id, text: "", status: "verified" }); }); setEditing(id); }} data-testid="add-study">{S.addStudy}</Button>}>
        {p.education.length === 0 && <p className="muted">{S.empty}</p>}
        <ul className="plain fact-list">{p.education.map((e, i) => <Item key={e.id} testId="fact-study" what={e.text.slice(0, 60) || S.study} editing={editing === e.id} look={e.status === "draft"} onEdit={() => setEditing(e.id)} onRemove={() => edit((d) => { d.education.splice(i, 1); })} view={<span>{e.text}</span>}
          editor={<TextEditor label={T.education.text} value={e.text} onCancel={() => { if (isBlank(e.text)) edit((d) => { d.education = d.education.filter((q) => q.id !== e.id); }); stop(); }} onDone={(v) => { edit((d) => { const x = d.education.find((q) => q.id === e.id); if (x) { x.text = v; x.status = "verified"; } }); stop(); }} />} />)}</ul>
      </Group>
      <Group id="see-languages" title={S.languages} add={<Button onClick={() => { const id = uid("l"); upd((x) => { x.languages.push({ id, name: "", level: "fluent", status: "verified" }); }); setEditing(id); }} data-testid="add-language">{S.addLanguage}</Button>}>
        {X.languages.length === 0 && <p className="muted">{S.empty}</p>}
        <ul className="plain fact-list">{X.languages.map((l) => <Item key={l.id} testId="fact-language" what={l.name || T.dna.extras.language} editing={editing === l.id} look={l.status === "draft"} onEdit={() => setEditing(l.id)} onRemove={() => upd((x) => { x.languages = x.languages.filter((q) => q.id !== l.id); })} view={<span>{l.name || "…"} <span className="muted">· {T.dna.extras.levels[l.level]}</span></span>}
          editor={<LanguageEditor l={l} onCancel={() => { if (isBlank(l.name)) upd((x) => { x.languages = x.languages.filter((q) => q.id !== l.id); }); stop(); }} onDone={(n) => { upd((x) => { const q = x.languages.find((y) => y.id === l.id); if (q) Object.assign(q, n, { status: "verified" }); }); stop(); }} />} />)}</ul>
      </Group>
      <Group id="see-certs" title={S.certs} add={<Button onClick={() => { const id = uid("c"); upd((x) => { x.certifications.push({ id, name: "", status: "verified" }); }); setEditing(id); }} data-testid="add-cert">{S.addCert}</Button>}>
        {X.certifications.length === 0 && <p className="muted">{S.empty}</p>}
        <ul className="plain fact-list">{X.certifications.map((c) => <Item key={c.id} testId="fact-cert" what={c.name || T.dna.extras.certName} editing={editing === c.id} look={c.status === "draft"} onEdit={() => setEditing(c.id)} onRemove={() => upd((x) => { x.certifications = x.certifications.filter((q) => q.id !== c.id); })} view={<span>{c.name || "…"}{c.issuer ? <span className="muted"> · {c.issuer}</span> : null}{c.year ? <span className="muted"> · {c.year}</span> : null}</span>}
          editor={<CertEditor c={c} onCancel={() => { if (isBlank(c.name)) upd((x) => { x.certifications = x.certifications.filter((q) => q.id !== c.id); }); stop(); }} onDone={(n) => { upd((x) => { const q = x.certifications.find((y) => y.id === c.id); if (q) { Object.assign(q, { name: n.name, status: "verified" }); if (n.issuer) q.issuer = n.issuer; else delete q.issuer; if (n.year) q.year = n.year; else delete q.year; } }); stop(); }} />} />)}</ul>
      </Group>
      <Group id="see-projects" title={S.projects} add={<Button onClick={() => { const id = uid("j"); upd((x) => { x.projects.push({ id, name: "", text: "", status: "verified" }); }); setEditing(id); }} data-testid="add-project">{S.addProject}</Button>}>
        {X.projects.length === 0 && <p className="muted">{S.empty}</p>}
        <ul className="plain fact-list">{X.projects.map((j) => <Item key={j.id} testId="fact-project" what={j.name || S.project} editing={editing === j.id} look={j.status === "draft"} onEdit={() => setEditing(j.id)} onRemove={() => upd((x) => { x.projects = x.projects.filter((q) => q.id !== j.id); })} view={<span><strong>{j.name || "…"}</strong> <span className="muted">{j.text}</span></span>}
          editor={<ProjectEditor j={j} onCancel={() => { if (isBlank(j.name) && isBlank(j.text)) upd((x) => { x.projects = x.projects.filter((q) => q.id !== j.id); }); stop(); }} onDone={(n) => { upd((x) => { const q = x.projects.find((y) => y.id === j.id); if (q) Object.assign(q, n, { status: "verified" }); }); stop(); }} />} />)}</ul>
      </Group>
    </div>
  );
}

function TextEditor({ label, value, onDone, onCancel }: { label: string; value: string; onDone: (v: string) => void; onCancel: () => void }) {
  const [v, setV] = useState(value), focusRef = useFirstFocus<HTMLDivElement>();
  return <div className="fact-form" ref={focusRef}><Input ariaLabel={label} placeholder={label} value={v} onChange={setV} /><Done disabled={isBlank(v)} onDone={() => onDone(v.trim())} onCancel={onCancel} /></div>;
}
function BulletEditor({ id, text, onDone, onCancel }: { id: string; text: string; onDone: (t: string) => void; onCancel: () => void }) {
  const [v, setV] = useState(text), focusRef = useFirstFocus<HTMLDivElement>();
  return <div className="fact-form" ref={focusRef}><TextAreaField id={`fb-${id}`} label={T.roles.bulletHint} srOnlyLabel rows={2} placeholder={T.roles.bulletHint} value={v} onChange={setV} /><Done disabled={isBlank(v)} onDone={() => onDone(v.trim())} onCancel={onCancel} /></div>;
}
function LanguageEditor({ l, onDone, onCancel }: { l: NonNullable<P["extras"]>["languages"][number]; onDone: (n: { name: string; level: typeof l.level }) => void; onCancel: () => void }) {
  const [name, setName] = useState(l.name), [level, setLevel] = useState(l.level), focusRef = useFirstFocus<HTMLDivElement>();
  return <div className="fact-form" ref={focusRef}><div className="fact-fields"><Input ariaLabel={T.dna.extras.language} placeholder={T.dna.extras.language} value={name} onChange={setName} /><SelectField id={`fl-${l.id}`} label={T.dna.extras.level} srOnlyLabel value={level} onChange={(v) => setLevel(v as typeof level)} options={LEVELS.map((x) => ({ value: x, label: T.dna.extras.levels[x] }))} /></div><Done disabled={isBlank(name)} onDone={() => onDone({ name: name.trim(), level })} onCancel={onCancel} /></div>;
}
function CertEditor({ c, onDone, onCancel }: { c: NonNullable<P["extras"]>["certifications"][number]; onDone: (n: { name: string; issuer: string; year: number | null }) => void; onCancel: () => void }) {
  const [name, setName] = useState(c.name), [issuer, setIssuer] = useState(c.issuer ?? ""), [year, setYear] = useState(c.year ? String(c.year) : ""), focusRef = useFirstFocus<HTMLDivElement>();
  return <div className="fact-form" ref={focusRef}><div className="fact-fields"><Input ariaLabel={T.dna.extras.certName} placeholder={T.dna.extras.certName} value={name} onChange={setName} /><Input ariaLabel={T.dna.extras.issuer} placeholder={T.dna.extras.issuer} value={issuer} onChange={setIssuer} /><Input ariaLabel={T.dna.extras.yearShort} placeholder={T.dna.extras.yearShort} narrow type="number" value={year} onChange={setYear} /></div><Done disabled={isBlank(name)} onDone={() => onDone({ name: name.trim(), issuer: issuer.trim(), year: year && Number.isFinite(Number(year)) ? Number(year) : null })} onCancel={onCancel} /></div>;
}
function ProjectEditor({ j, onDone, onCancel }: { j: NonNullable<P["extras"]>["projects"][number]; onDone: (n: { name: string; text: string }) => void; onCancel: () => void }) {
  const [name, setName] = useState(j.name), [text, setText] = useState(j.text), focusRef = useFirstFocus<HTMLDivElement>();
  return <div className="fact-form" ref={focusRef}><Input ariaLabel={T.dna.extras.projectName} placeholder={T.dna.extras.projectName} value={name} onChange={setName} /><TextAreaField id={`fp-${j.id}`} label={T.dna.extras.projectText} srOnlyLabel rows={2} placeholder={T.dna.extras.projectText} value={text} onChange={setText} /><Done disabled={isBlank(name) || isBlank(text)} onDone={() => onDone({ name: name.trim(), text: text.trim() })} onCancel={onCancel} /></div>;
}
