// The Job screen: the three scores of a job (Skills fit, Can you take it, Job match) with what each rests on, or where the job is (waiting, running, paused, interrupted, refused, failed, skipped). There is no verdict label.
// Every action for THIS job lives in ONE bar at the foot of the page and shows only what is valid in the job's state; new jobs start only on the New job page. The wording of a pause comes from the approved
// access catalogue (through the main process); everything else is in jobs-messages.ts.
import { useCallback, useEffect, useRef, useState } from "react";
import type { CvAppBridge, UiJobDetail } from "../shared/contract.ts";
import { BUILD, CARD, JOB_NEW, SCORES, STATES, WAITING, stageOf } from "./jobs-messages.ts";
import { service } from "./service.ts";
import { EASE, gsap, reducedMotion, useGSAP } from "./motion.ts";
import { Banner, BrandMark, Button, FitRing, Icon, TextArea, WorkingRing } from "./ui.tsx";

const capFirst = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
type ExtraKind = UiJobDetail["extras"][number]["kind"];
const EXTRA_KINDS: [ExtraKind, string][] = [["cover-note", BUILD.extras.cover], ["interview-prep", BUILD.extras.prep], ["recruiter-message", BUILD.extras.recruiter], ["company-brief", BUILD.extras.brief]];
type Act = { id: string; label: string; onClick: () => void; kind?: "primary" | "secondary"; testid?: string; on?: boolean };
export function JobDetail({ bridge, id, onOpenProfile }: { bridge: CvAppBridge; id: string; onOpenProfile?: () => void; onOpen?: (id: string) => void }) {
  const [job, setJob] = useState<UiJobDetail | null | undefined>(undefined), [problem, setProblem] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const alive = useRef(true); useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const load = useCallback(async () => { const r = await bridge.invoke("jobs:get", { id }); if (!alive.current) return; if (r.ok) setJob(r.data); else setProblem(r.error.message); }, [bridge, id]);
  useEffect(() => { setJob(undefined); void load(); return bridge.on("jobs:changed", () => void load()); }, [bridge, id, load]);
  // The agents at work: the real steps of the run, as they begin and end (only seen while this page is open).
  const [stages, setStages] = useState<{ label: string; done: boolean }[]>([]);
  useEffect(() => bridge.on("jobs:step", (e) => {
    if (e.jobId !== id) return; const label = stageOf(e.scope, e.name); if (!label) return;
    setStages((cur) => { const i = cur.findIndex((x) => x.label === label); const next = i >= 0 ? cur.map((x, k) => (k === i ? { ...x, done: e.phase === "done" } : x)) : e.phase === "start" ? [...cur, { label, done: false }] : cur; return next; });
  }), [bridge, id]);
  useEffect(() => { if (!(job && (job.queue !== null || job.status === "analysing"))) setStages([]); }, [job]);
  // One press at a time: a second press while one is being handled does nothing (the main process also refuses a second build of the same job).
  const pressing = useRef(false);
  const guarded = async (fn: () => Promise<void>) => { if (pressing.current) return; pressing.current = true; setBusy(true); setProblem(null); try { await fn(); } finally { pressing.current = false; if (alive.current) setBusy(false); } };
  const outcome = async (r: Awaited<ReturnType<CvAppBridge["invoke"]>>, fallback?: string) => { if (!alive.current) return; const x = r as { ok: boolean; error?: { message: string }; data?: { queued?: boolean; note?: string | null } }; if (!x.ok) setProblem(x.error!.message); else if (x.data?.queued === false) setProblem(x.data.note ?? fallback ?? "That can't be done yet."); else await load(); };
  const build = (o: { layout?: "shorter" | "anyway"; ignoreQuestions?: boolean; refreshProfile?: boolean } = {}) => guarded(async () => outcome(await bridge.invoke("jobs:build", { id, layout: o.layout, ignoreQuestions: o.ignoreQuestions, refreshProfile: o.refreshProfile }), "This job can't be built yet. Check that your profile is complete."));
  const [pickedExtra, setPickedExtra] = useState<ExtraKind | null>(null);
  const extra = (kind: ExtraKind) => guarded(async () => { setPickedExtra(kind); outcome(await bridge.invoke("jobs:extra", { id, kind })); });
  const run = (channel: "jobs:analyse" | "jobs:resume" | "jobs:skip") => guarded(async () => outcome(await bridge.invoke(channel, { id })));

  // The scores arrive as one authored moment: the ring counts up, then the other two scores and the proof settle in. A job opened from the list plays the same thing at half length.
  const articleRef = useRef<HTMLElement>(null), mode = useRef<"fresh" | "quick" | "none">("quick"), modeId = useRef(id);
  if (modeId.current !== id) { modeId.current = id; mode.current = "quick"; }
  if (job && (job.queue !== null || job.status === "analysing")) mode.current = job.build.state === "building" ? "none" : "fresh";
  const isActive = !!job && (job.queue !== null || job.status === "analysing");
  const scoresShown = !!job && !!job.analysis && !isActive;
  useGSAP(() => {
    if (!scoresShown || reducedMotion() || mode.current === "none") return;
    const k = mode.current === "fresh" ? 1 : 0.5, from = { clearProps: "opacity,transform" };
    gsap.timeline({ defaults: { ease: EASE } })
      .from(".reply-head", { opacity: 0, y: 6, duration: 0.3 * k, ...from })
      .from(".scores-grid .score", { opacity: 0, y: 10, duration: 0.45 * k, stagger: 0.1 * k, ...from }, 0.3 * k)
      .from(".scores-meta, .scores-note, .scores-why", { opacity: 0, y: 8, duration: 0.4 * k, stagger: 0.07 * k, ...from }, ">-0.1")
      .from(".lead, .job > .banner, .evidence", { opacity: 0, y: 12, duration: 0.5 * k, stagger: 0.08 * k, ...from }, ">-0.2");
  }, { scope: articleRef, dependencies: [scoresShown, job?.id] });

  if (problem && !job) return <p role="alert" className="problem" data-testid="problem">{problem}</p>;
  if (job === undefined) return <p className="muted">Opening…</p>;
  if (job === null) return <Banner message={{ id: "job.missing", tone: "warn", ...STATES.missing, actions: [], details: "" }} handled={() => false} onAction={() => undefined} />;
  const active = job.queue !== null || job.status === "analysing";
  const v = job.analysis, f = job.build.failure;
  const note = (key: "interrupted" | "needs_input" | "failed" | "skipped") => <Banner message={{ id: `job.${key}`, tone: key === "skipped" ? "info" : "warn", ...STATES[key], actions: [], details: "" }} handled={() => false} onAction={() => undefined} />;
  const headline = v?.summary || "";
  const coachBody = job.coach ? (job.coach.replace(/^[^\n]{0,24}?(apply|long shot|skip)[^\n]{0,16}?\d{1,3}\s?%[^\n]*\n+/i, "").replace(/^[^\n]{0,40}?skills fit[^\n]*\n+/i, "").trim() || job.coach) : ""; // the first line repeats what the scores above say (a job analysed by v0.0.1 opens with its old label)
  const written = EXTRA_KINDS.filter(([k]) => job.extras.some((e) => e.kind === k)), shownExtra = pickedExtra ?? written[0]?.[0] ?? null, extraText = job.extras.find((e) => e.kind === shownExtra);
  const analysedState = job.status === "analysed" || job.status === "built";

  // ---- the action bar: what is valid for THIS job in its state, each button once ----
  const skip: Act = { id: "skip", label: CARD.skip, onClick: () => void run("jobs:skip") };
  const profile: Act[] = onOpenProfile ? [{ id: "profile", label: CARD.openProfile, onClick: onOpenProfile }] : [];
  const extrasActs: Act[] = EXTRA_KINDS.map(([k, label]) => ({ id: `extra-${k}`, label, testid: `extra-${k}`, on: job.extras.some((e) => e.kind === k), onClick: () => { if (job.extras.some((e) => e.kind === k)) setPickedExtra(k); else void extra(k); } })); // a saved one is opened, never written again
  let acts: Act[] = [], barNote = "";
  if (job.queue?.state === "queued") { acts = [skip]; barNote = CARD.barQueued; }
  else if (active) barNote = CARD.barBusy;
  else if (job.status === "paused") {
    const given = (job.pause?.actions ?? []).filter((a) => a.id === "open_account" || a.id === "resume");
    acts = [...given.filter((a) => a.id === "open_account").map((a): Act => ({ id: "manage", label: a.label, testid: "manage-usage", onClick: () => void bridge.invoke("app:openLink", { url: service() === "openai" ? "https://chatgpt.com/settings/usage" : "https://claude.ai/" }) })),
      { id: "resume", label: given.find((a) => a.id === "resume")?.label ?? CARD.resume, kind: "primary", onClick: () => void run("jobs:resume") }, skip];
  }
  else if (job.status === "interrupted") acts = [{ id: "resume", label: CARD.resume, kind: "primary", onClick: () => void run("jobs:resume") }, skip];
  else if (job.build.state === "needs_fact") acts = [{ id: "added", label: BUILD.fact.added, kind: "primary", testid: "build-added", onClick: () => void build({ refreshProfile: true }) }, { id: "without", label: BUILD.fact.without, testid: "build-without", onClick: () => void build({ ignoreQuestions: true }) }, ...profile, skip];
  else if (job.build.state === "needs_layout") acts = [{ id: "shorter", label: BUILD.layout.shorter, kind: "primary", onClick: () => void build({ layout: "shorter" }) }, { id: "anyway", label: BUILD.layout.anyway, onClick: () => void build({ layout: "anyway" }) }, skip];
  else if (job.status === "needs_input") acts = [{ id: "resume", label: CARD.resume, kind: "primary", onClick: () => void run("jobs:resume") }, skip];
  else if (job.status === "failed") {
    if (f?.kind === "checker") acts = [{ id: "added", label: BUILD.refused.added, kind: "primary", testid: "build-added", onClick: () => void build({ refreshProfile: true }) }, { id: "again", label: BUILD.refused.again, testid: "build", onClick: () => void build() }, ...profile, skip];
    else if (f?.kind === "unreadable") acts = [{ id: "again", label: CARD.again, kind: "primary", testid: "analyse-again", onClick: () => void run("jobs:analyse") }, skip];
    else acts = [{ id: "again", label: CARD.tryAgain, kind: "primary", testid: "try-again", onClick: () => void (v ? build() : run("jobs:analyse")) }, skip];
  }
  else if (job.status === "skipped") acts = [{ id: "again", label: CARD.again, kind: "primary", onClick: () => void run("jobs:analyse") }];
  else if (job.status === "built") acts = [{ id: "open", label: BUILD.built.open, kind: "primary", testid: "open-cv", onClick: () => void bridge.invoke("jobs:openPdf", { id }) }, { id: "reveal", label: BUILD.built.reveal, onClick: () => void bridge.invoke("jobs:reveal", { id }) }, { id: "again", label: CARD.buildAgain, testid: "build-again", onClick: () => void build() }, ...extrasActs];
  else if (job.status === "analysed") acts = [{ id: "build", label: CARD.build, kind: "primary", testid: "build", onClick: () => void build() }, ...extrasActs, skip, { id: "reanalyse", label: CARD.again, onClick: () => void run("jobs:analyse") }];

  return (
    <div className="job-screen">
    <article className="job" data-testid="job-detail" data-status={job.status} ref={articleRef}>
      <div className="ad-msg"><span className="ad-icon" aria-hidden="true"><Icon name={job.source === "link" ? "link" : "doc"} /></span><div className="ad-text"><h1 className="ad-title">{job.title}</h1><span className="muted small">{job.url ? "From a link you pasted." : JOB_NEW.adSource}</span></div></div>
      {problem && <p role="alert" className="problem" data-testid="problem">{problem}</p>}
      {active && (
        <section className={`card working-card${job.queue?.state === "queued" ? " is-queued" : ""}`} aria-live="polite" data-testid="working">
          <WorkingRing size={64} />
          <div className="working-text"><p className="working-line"><strong>{job.queue?.state === "queued" ? WAITING.queued(job.queue.position, job.queue.blocked) : job.build.state === "building" ? BUILD.working : WAITING.running}</strong></p>
          <p className="muted small">{job.build.state === "building" ? BUILD.usually : WAITING.usually}</p>
          {job.queue?.state !== "queued" && stages.length > 0 && <ul className="stages" data-testid="stages">{stages.map((x) => <li key={x.label} className={x.done ? "stage-done" : "stage-on"}>{x.done ? <Icon name="check" /> : <WorkingRing size={16} />}<span>{x.label}</span><span className="sr-only">{x.done ? ", done" : ", working"}</span></li>)}</ul>}</div>
        </section>
      )}
      {!active && job.status === "paused" && job.pause && <Banner message={{ ...job.pause, actions: [] }} handled={() => false} onAction={() => undefined} />}
      {!active && job.status === "interrupted" && note("interrupted")}
      {!active && job.status === "needs_input" && job.build.state !== "needs_fact" && job.build.state !== "needs_layout" && note("needs_input")}
      {!active && job.status === "failed" && (
        f?.kind === "checker" ? (
          <section className="card refused" data-testid="refused"><h2>{BUILD.refused.title}</h2><p>{BUILD.refused.why}</p>
            {f.problems.length > 0 && <><p className="refused-label">{BUILD.refused.claims}</p><ul className="rows refused-list" data-testid="refused-claims">{f.problems.slice(0, 5).map((p, i) => <li key={i}><span className="row-mark" aria-hidden="true"><Icon name="minus" /></span><span className="txt">{p}</span></li>)}</ul></>}
            <p className="muted">{BUILD.refused.next}</p></section>
        ) : f?.kind === "render" ? <Banner message={{ id: "job.render_failed", tone: "warn", ...BUILD.renderFailed, actions: [], details: "" }} handled={() => false} onAction={() => undefined} />
        : f?.kind === "unreadable" ? <Banner message={{ id: "job.unreadable", tone: "warn", ...BUILD.unreadable, actions: [], details: "" }} handled={() => false} onAction={() => undefined} />
        : f?.kind === "provider" ? <Banner message={{ id: "job.provider_failed", tone: "warn", ...BUILD.providerFailed, actions: [], details: "" }} handled={() => false} onAction={() => undefined} />
        : f ? <Banner message={{ id: "job.build_failed", tone: "warn", ...BUILD.otherFailed, actions: [], details: "" }} handled={() => false} onAction={() => undefined} />
        : note("failed")
      )}
      {!active && job.status === "skipped" && note("skipped")}
      {!active && job.build.state === "needs_fact" && <section className="card" data-testid="needs-fact"><h2>{BUILD.fact.title}</h2><p className="pre">{job.build.question}</p></section>}
      {!active && job.build.state === "needs_layout" && <section className="card" data-testid="needs-layout"><h2>{BUILD.layout.title}</h2><p>{BUILD.layout.why(capFirst(job.build.layoutWhy ?? "It runs to more than one page"))}</p></section>}
      {!active && job.build.state === "built" && <section className="card built-card" data-testid="built"><div className="built-text"><h2>{BUILD.built.title}</h2><p className="muted small">{BUILD.built.versions(job.build.versions)}</p></div></section>}
      {job.reanalysing && !active && <Banner message={{ id: "job.updating", tone: "info", ...BUILD.updating, actions: [], details: "" }} handled={() => false} onAction={() => undefined} />}
      {v && !active && (
        <>
          <div className="reply">
            <div className="reply-head"><span className="reply-av" aria-hidden="true"><BrandMark size={16} /></span><strong>{JOB_NEW.claude}</strong></div>
            <section className="card scores" data-testid="scores">
              <h2 className="sr-only">{SCORES.title}</h2>
              <p className="scores-role">{job.title}</p>
              {[v.location, v.workMode, v.seniority, v.salary].some(Boolean) && <p className="meta scores-meta">{[v.location, v.workMode, v.seniority, v.salary].filter(Boolean).map((m, i) => <span key={i}>{m}</span>)}</p>}
              <div className="scores-grid">
                <div className="score score-fit" data-testid="score-fit" data-state={v.fit.state}>
                  <h3 className="score-title">{SCORES.fit.title}</h3>
                  <FitRing fit={v.fit.percent} large animate={mode.current === "fresh" ? true : mode.current === "quick" ? "quick" : false} />
                  <p className="score-why">{v.fit.state === "known" ? SCORES.fit.hint : v.fit.state === "unknown" ? SCORES.fit.unknownWhy : SCORES.fit.unavailable}</p>
                </div>
                <div className="score score-take" data-testid="score-take" data-status={v.take.status}>
                  <h3 className="score-title">{SCORES.take.title}</h3>
                  <p className="score-value" data-testid="take-value">{SCORES.take[v.take.status]}</p>
                  <p className="score-why">{v.take.reason}</p>
                  {v.take.quotes.length > 0 && <ul className="score-quotes" data-testid="take-quotes">{v.take.quotes.map((q, i) => <li key={i}><span className="muted small">{SCORES.quoteLabel}</span> “{q}”</li>)}</ul>}
                </div>
                <div className="score score-match" data-testid="score-match" data-state={v.match.state}>
                  <h3 className="score-title">{SCORES.match.title}</h3>
                  <p className="score-value" data-testid="match-value">{v.match.state === "unavailable" ? SCORES.match.unavailable : v.match.items.length === 0 ? SCORES.match.unknown : v.match.summary}</p>
                  {v.match.state === "known" && v.match.items.length > 0 ? (
                    <ul className="match-items" data-testid="match-items">{v.match.items.map((i) => (
                      <li key={i.key} data-result={i.result}><span className={`st st-${i.result}`}><Icon name={i.result === "met" ? "check" : i.result === "not_met" ? "warn" : "info"} />{SCORES.result[i.result]}</span><span className="rb"><strong>{SCORES.items[i.key] ?? i.key}</strong><span className="muted small">{i.reason}</span></span></li>
                    ))}</ul>
                  ) : <p className="score-why">{v.match.state === "unavailable" ? v.match.reason : "You haven't set any preferences to check."}</p>}
                </div>
              </div>
              {v.legacy && <p className="muted small scores-note" data-testid="older-note">{SCORES.older}</p>}
              {headline && <div className="scores-why"><h2 className="why-label">{CARD.why}</h2><p className="pre">{headline}</p></div>}
            </section>
          </div>
          <p className="lead">{JOB_NEW.lead}</p>
          {v.strengths.length > 0 && <section className="card evidence"><h2>{CARD.strengths}</h2><ul className="rows">{v.strengths.map((x, i) => <li key={i}><span className="row-mark good" aria-hidden="true"><Icon name="check" /></span><span className="txt">{x}</span></li>)}</ul></section>}
          {v.gaps.length > 0 && <section className="card evidence"><h2>{CARD.gaps}</h2><ul className="rows">{v.gaps.map((g, i) => <li key={i}><span className="row-mark" aria-hidden="true"><Icon name="minus" /></span><div className="txt"><strong>{g.gap}</strong>{g.handle && <p className="handle"><span className="handle-label">{CARD.handle}</span>{g.handle}</p>}</div></li>)}</ul></section>}
          {job.coach && <section className="card evidence" data-testid="coach-note"><h2>{CARD.note}</h2><p className="pre evidence-note">{coachBody}</p></section>}
        </>
      )}
      {analysedState && !active && (
        <section className="card evidence extras" data-testid="extras"><h2>{BUILD.extras.title}</h2><p className="muted small extras-hint">{extraText ? JOB_NEW.extrasHint : `${JOB_NEW.extrasHint} ${JOB_NEW.extrasPick}`}</p>
          {extraText && <ExtraItem key={extraText.kind} bridge={bridge} text={extraText.text} jobTitle={job.title} label={EXTRA_KINDS.find(([k]) => k === extraText.kind)![1]} />}
        </section>
      )}
    </article>
    <div className="action-bar" role="group" aria-label={CARD.actions} data-testid="action-bar" data-status={job.status}>
      {barNote && <span className="action-note muted small" data-testid="action-note">{barNote}</span>}
      {acts.map((a) => <Button key={a.id} kind={a.kind ?? "secondary"} disabled={busy} onClick={a.onClick} data-testid={a.testid ?? `act-${a.id}`}>{a.label}{a.on && <span className="seg-dot" aria-hidden="true" />}</Button>)}
    </div>
    </div>
  );
}

// One extra: read it, copy it, or edit it first and then copy it or save it as a .txt file. Edits live only in this box (they are not stored in the app); the page never sees the file path.
function ExtraItem({ bridge, text, jobTitle, label }: { bridge: CvAppBridge; text: string; jobTitle: string; label: string }) {
  const [editing, setEditing] = useState(false), [draft, setDraft] = useState(text), [note, setNote] = useState<string | null>(null);
  useEffect(() => { setDraft(text); }, [text]);
  const shown = draft;
  const flash = (m: string) => { setNote(m); setTimeout(() => setNote((n) => (n === m ? null : n)), 2500); };
  const copy = async () => { const r = await bridge.invoke("app:copy", { text: shown }); if (r.ok) flash(BUILD.extras.copied); };
  const save = async (format: "txt" | "docx" | "pdf") => { const r = await bridge.invoke("data:saveText", { name: `${label}, ${jobTitle}`, text: shown, format }); if (!r.ok || r.data.status === "failed") flash(BUILD.extras.saveFailed); else if (r.data.status === "saved") flash(BUILD.extras.saved); };
  return (
    <div className="extra" data-testid="extra"><h3 className="label">{label}</h3>
      <div className="extra-body">{editing ? <TextArea ariaLabel={`${label}: text`} rows={8} value={draft} onChange={setDraft} /> : <p className="pre extra-text">{shown}</p>}
      <div className="extra-foot row"><Button onClick={() => void copy()}>{BUILD.extras.copy}</Button><Button onClick={() => void save("txt")} data-testid="extra-save">{BUILD.extras.save}</Button><Button onClick={() => void save("docx")} data-testid="extra-save-docx">{BUILD.extras.saveWord}</Button><Button onClick={() => void save("pdf")} data-testid="extra-save-pdf">{BUILD.extras.savePdf}</Button><Button onClick={() => setEditing(!editing)}>{editing ? BUILD.extras.doneEdit : BUILD.extras.edit}</Button>{draft !== text && !editing && <Button onClick={() => setDraft(text)}>{BUILD.extras.reset}</Button>}</div></div>
      {draft !== text && <p className="muted small">{BUILD.extras.editedNote}</p>}
      <p className="muted small" role="status">{note ?? ""}</p>
    </div>
  );
}
