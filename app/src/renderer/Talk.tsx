// Talk (My profile): a saved conversation about the person's work. They type, dictate (on this Mac) or attach CVs (several at once, by the button or by dropping them). Truefit answers with a short reply and,
// when something should change, a CARD showing the exact before and after. Nothing changes until Save; "Not this" throws the suggestion away. The page never holds a suggestion's contents: it asks the
// main process to Save or discard one by its id. Hard facts and "What I want" are never touched here.
import { useCallback, useEffect, useRef, useState, type DragEvent } from "react";
import type { CvAppBridge, TalkAttached, TalkView, UiMessage, UiTalkChange, UiTalkMessage, UiTalkProposal } from "../shared/contract.ts";
import { PROFILE } from "./profile-messages.ts";
import { Banner, Button, Icon } from "./ui.tsx";
import { useDictation } from "./Dictate.tsx";
import { micSupported } from "./mic.ts";

const C = PROFILE.talk.card;
const verb = (c: UiTalkChange) => (c.action === "add" ? C.add : c.action === "edit" ? C.edit : C.remove);

function ChangeItem({ c }: { c: UiTalkChange }) {
  return (
    <li className={`chg chg-${c.action}`} data-testid="talk-change" data-action={c.action}>
      <p className="chg-head"><strong>{verb(c)}</strong> {c.what.toLowerCase()}{c.where ? <span className="muted"> · {c.where}</span> : null}{c.needsLook && <span className="mark-review"><Icon name="info" />{C.needsLook}</span>}</p>
      {c.action === "edit" && <div className="chg-pair"><div><span className="chg-label">{C.before}</span><p className="chg-before">{c.before}</p></div><div><span className="chg-label">{C.after}</span><p className="chg-after">{c.after}</p></div></div>}
      {c.action === "add" && <p className="chg-after">{c.after}</p>}
      {c.action === "remove" && <p className="chg-before chg-gone">{c.before}</p>}
      {c.affected.length > 0 && <div className="chg-affected"><p className="muted small">{c.action === "remove" ? C.goWith(c.affected.length) : C.under(c.affected.length)}</p><ul className="plain">{c.affected.map((a, i) => <li key={i} className={c.action === "remove" ? "chg-gone" : ""}>{a}</li>)}</ul></div>}
      {c.from && <p className="muted small">{C.from(c.from)}</p>}
    </li>
  );
}

function Proposal({ p, busy, onSave, onDiscard, problem }: { p: UiTalkProposal; busy: boolean; onSave: () => void; onDiscard: () => void; problem: string | null }) {
  if (p.status !== "pending") {
    const text = p.status === "saved" ? C.saved : p.status === "discarded" ? C.discarded : p.status === "stale" ? C.stale : C.expired;
    return (
      <div className={`proposal proposal-${p.status}`} data-testid="proposal-card" data-status={p.status}>
        <p className="proposal-status"><Icon name={p.status === "saved" ? "check" : "info"} />{text}</p>
        {p.status === "saved" && p.changes.length > 0 && <details><summary>{C.title}</summary><ul className="plain chg-list">{p.changes.map((c, i) => <ChangeItem key={i} c={c} />)}</ul></details>}
      </div>
    );
  }
  return (
    <div className="proposal proposal-pending" data-testid="proposal-card" data-status="pending" role="group" aria-label={C.title}>
      <h3 className="proposal-title">{C.title}</h3>
      <ul className="plain chg-list">{p.changes.map((c, i) => <ChangeItem key={i} c={c} />)}</ul>
      {p.notes.length > 0 && <div className="proposal-notes"><p className="muted small">{C.notes}</p><ul className="plain">{p.notes.map((n, i) => <li key={i} className="small">{n}</li>)}</ul></div>}
      {problem && <p role="alert" className="problem small" data-testid="proposal-problem">{problem}</p>}
      <div className="row"><Button onClick={onDiscard} disabled={busy} data-testid="proposal-discard">{C.discard}</Button><Button kind="primary" onClick={onSave} disabled={busy} data-testid="proposal-save">{busy ? C.saving : C.save}</Button></div>
    </div>
  );
}

export function Talk({ bridge, prepare, onSaved, disabled }: { bridge: CvAppBridge; prepare: () => Promise<boolean>; onSaved: () => void; disabled?: boolean }) {
  const T = PROFILE.talk;
  const [view, setView] = useState<TalkView>({ messages: [], busy: false }), [text, setText] = useState(""), [files, setFiles] = useState<TalkAttached[]>([]), [working, setWorking] = useState(false), [saving, setSaving] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null), [msg, setMsg] = useState<UiMessage | null>(null), [cardProblem, setCardProblem] = useState<{ id: string; text: string } | null>(null), [drag, setDrag] = useState(false);
  const log = useRef<HTMLDivElement>(null), stopped = useRef(false);
  const dict = useDictation(bridge, (said) => setText((t) => (t.trim() ? `${t.trimEnd()} ${said}` : said)));
  useEffect(() => { let live = true; void bridge.invoke("talk:get").then((r) => { if (live && r.ok) setView(r.data); }); return () => { live = false; }; }, [bridge]);
  useEffect(() => { log.current?.scrollTo?.({ top: log.current.scrollHeight }); }, [view.messages.length, working]);
  const addPicked = useCallback((r: { files: TalkAttached[]; refused: { name: string; reason: string }[] }) => {
    setFiles((cur) => [...cur, ...r.files].slice(0, 6));
    setProblem(r.refused.length ? r.refused.map((x) => `${x.name}: ${PROFILE.import.fileBad[x.reason as "unsupported"] ?? PROFILE.import.fileBad.unreadable}`).join(" ") : null);
  }, []);
  const pick = async () => { setProblem(null); const r = await bridge.invoke("talk:pick"); if (r.ok) addPicked(r.data); else setProblem(r.error.message); };
  const drop = async (e: DragEvent) => { e.preventDefault(); setDrag(false); const list = Array.from(e.dataTransfer?.files ?? []); if (!list.length || !bridge.dropFiles) return; const r = await bridge.dropFiles(list); if (r.ok) addPicked(r.data); else setProblem(r.error.message); };
  const send = async () => {
    if (working || (!text.trim() && !files.length)) return;
    stopped.current = false; setWorking(true); setProblem(null); setMsg(null); setCardProblem(null);
    const ok = await prepare(); // edits in the forms are saved first, so a suggestion is made for what is really stored
    if (!ok || stopped.current) { setWorking(false); return; } // Stop while the forms were being saved: nothing is sent
    const sentText = text, sentFiles = files, before = view.messages.length; setText(""); setFiles([]);
    const r = await bridge.invoke("talk:send", { text: sentText, tokens: sentFiles.map((f) => f.token) }); setWorking(false);
    if (!r.ok) { setProblem(r.error.message); setText(sentText); setFiles(sentFiles); return; }
    setView(r.data.view);
    if (r.data.status === "refused") {
      if (r.data.message) setMsg(r.data.message); else if (r.data.reason !== "cancelled") setProblem(T.refused[r.data.reason]);
      if (r.data.reason === "busy" || r.data.reason === "empty" || r.data.reason === "file") { setText(sentText); setFiles(sentFiles); }
      else if (r.data.reason === "cancelled" && r.data.view.messages.length === before) setText(sentText); // stopped before anything was recorded: the words are given back
    }
  };
  const stop = () => { stopped.current = true; void bridge.invoke("talk:cancel"); };
  const save = async (id: string) => {
    setSaving(id); setCardProblem(null);
    if (!(await prepare())) { setSaving(null); return; }
    const r = await bridge.invoke("talk:save", { id }); setSaving(null);
    if (!r.ok) { setCardProblem({ id, text: r.error.message }); return; }
    setView(r.data.view);
    if (r.data.status === "refused") setCardProblem({ id, text: r.data.message }); else onSaved();
  };
  const discard = async (id: string) => { const r = await bridge.invoke("talk:discard", { id }); if (r.ok) setView(r.data.view); };
  const mic = micSupported(), busy = working || disabled;
  return (
    <section className={`talk${drag ? " talk-drag" : ""}`} data-testid="talk" aria-labelledby="talk-h" onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)} onDrop={(e) => void drop(e)}>
      <h2 id="talk-h" className="talk-title">{T.title}</h2>
      <p className="muted">{T.intro}</p>
      <p className="muted small" data-testid="talk-privacy">{T.privacy}</p>
      <p className="muted small">{T.note}</p>
      <div className="talk-log" ref={log} role="log" aria-live="polite" aria-label={T.title} data-testid="talk-log">
        {view.messages.length === 0 && <p className="muted talk-empty">{T.empty}</p>}
        {view.messages.map((m: UiTalkMessage) => (
          <div key={m.id} className={`talk-msg talk-${m.role}`} data-testid={`talk-${m.role}`}>
            <span className="talk-who">{m.role === "user" ? T.you : T.truefit}</span>
            <p className="talk-text">{m.text}</p>
            {m.files.length > 0 && <ul className="chips talk-files">{m.files.map((f, i) => <li key={i} className="chip"><Icon name="doc" />{f}</li>)}</ul>}
            {m.proposal && <Proposal p={m.proposal} busy={saving === m.proposal.id || !!saving} problem={cardProblem?.id === m.proposal.id ? cardProblem.text : null} onSave={() => void save(m.proposal!.id)} onDiscard={() => void discard(m.proposal!.id)} />}
          </div>
        ))}
        {working && <p className="muted talk-working" role="status" data-testid="talk-working">{T.sending}</p>}
      </div>
      {msg && <Banner message={msg} handled={() => false} onAction={() => undefined} />}
      {files.length > 0 && <ul className="chips talk-attached" aria-label={T.files(files.length)}>{files.map((f) => <li key={f.token} className="chip" data-testid="talk-file"><Icon name="doc" />{f.name}<button type="button" className="chip-x" aria-label={T.remove(f.name)} onClick={() => setFiles((c) => c.filter((x) => x.token !== f.token))}><Icon name="close" /></button></li>)}</ul>}
      <div className="composer talk-composer">
        <label htmlFor="talk-input" className="sr-only">{T.inputLabel}</label>
        <textarea id="talk-input" className="composer-input dict-area" rows={3} placeholder={T.placeholder} value={text} disabled={busy || dict.hearing} data-testid="talk-input"
          onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void send(); } }} />
        <div className="talk-tools">
          <Button onClick={() => void pick()} disabled={busy} data-testid="talk-attach"><Icon name="plus" />{T.attach}</Button>
          <span className="muted small talk-hint">{drag ? T.drop : T.attachHint}</span>
          <span className="talk-spacer" />
          {mic && <button type="button" className={`mic-btn${dict.rec ? " mic-on" : ""}`} onClick={() => void dict.toggle()} disabled={busy || dict.hearing} aria-pressed={dict.rec} aria-label={dict.rec ? PROFILE.talk.voice.stop : "Dictate"} title="Dictate" data-testid="talk-mic"><Icon name="mic" /></button>}
          {working ? <Button onClick={stop} data-testid="talk-stop">{T.stop}</Button> : <Button kind="primary" onClick={() => void send()} disabled={busy || (!text.trim() && !files.length)} data-testid="talk-send"><Icon name="send" />{T.send}</Button>}
        </div>
        {dict.rec && <span className="field-hint" role="status">{PROFILE.talk.voice.listeningHint}</span>}
        {dict.problem && <span className="field-error" role="alert">{dict.problem}</span>}
      </div>
      {problem && <p role="alert" className="problem" data-testid="talk-problem">{problem}</p>}
    </section>
  );
}
