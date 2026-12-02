// The Connect screen: pick the AI service (Claude or ChatGPT), press Connect, approve in the browser, and the app tests the connection by itself. There is one way to connect (your own
// plan), no key to paste and no box to tick; one short line under the button says who decides how plans may be used. When connected, ONE card shows the status with the same buttons for
// both services: Test connection, Usage, Disconnect and Use a different account. The wording of states comes from the main process (the approved catalogue); this file only decides what
// to show and which button does what. Reused by onboarding and by Settings > AI.
import { Card } from "@astryxdesign/core/Card";
import { useCallback, useEffect, useRef, useState } from "react";
import type { AccessView, CvAppBridge, SignInProgress, UiMessage } from "../shared/contract.ts";
import { Banner as ABanner } from "@astryxdesign/core/Banner";
import { HStack } from "@astryxdesign/core/HStack";
import { Banner, Button, Field } from "./ui.tsx";
import { serviceName, setService } from "./service.ts";

const HANDLED = new Set(["signin", "reconnect", "test", "retry", "open_account", "copy_diagnostics", "cancel"]);
const USAGE_URL = { claude: "https://claude.ai/settings/usage", openai: "https://chatgpt.com/settings/usage" } as const;
const NAMES = { claude: "Claude", openai: "ChatGPT" } as const;

export function Connect({ bridge, initial, onView, embedded }: { bridge: CvAppBridge; initial?: AccessView | null; onView?: (v: AccessView) => void; embedded?: boolean }) {
  const [view, setView] = useState<AccessView | null>(initial ?? null);
  const [result, setResult] = useState<UiMessage | null>(null);
  const [signin, setSignin] = useState<SignInProgress | null>(null);
  const [busy, setBusy] = useState(false), [code, setCode] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [switchTo, setSwitchTo] = useState<"claude" | "openai" | null>(null);
  const alive = useRef(true); useEffect(() => () => { alive.current = false; }, []);

  const take = useCallback((v: AccessView) => { if (!alive.current) return; setService(v.provider); setView(v); onView?.(v); }, [onView]);
  const call = useCallback(async <T,>(f: () => Promise<{ ok: true; data: T } | { ok: false; error: { message: string } }>): Promise<T | null> => {
    setBusy(true); setProblem(null);
    try { const r = await f(); if (!alive.current) return null; if (r.ok) return r.data; setProblem(r.error.message); return null; } finally { if (alive.current) setBusy(false); }
  }, []);

  useEffect(() => {
    if (!view) void bridge.invoke("access:get").then((r) => { if (!alive.current) return; if (r.ok) take(r.data); else setProblem(r.error.message); });
    const offChanged = bridge.on("access:changed", (v) => take(v));
    // The sign-in message stays on screen while it runs (the browser, then the automatic test); the final message arrives with `running: false`.
    const offSignin = bridge.on("access:signin", (p) => { if (alive.current) setSignin(p.running ? p : null); if (!p.running && alive.current) setResult(p.message); });
    return () => { offChanged(); offSignin(); };
  }, [bridge, take, view]);

  if (view) setService(view.provider); // before anything below is drawn, so every table reads the right service name
  if (!view) return <div className="connect">{problem ? <p role="alert" className="problem" data-testid="problem">{problem}</p> : <p className="muted">Checking your connection…</p>}</div>;

  const provider = view.provider, name = NAMES[provider];
  const act = async (id: string) => {
    setResult(null);
    switch (id) {
      case "signin": case "reconnect": { const r = await call(() => bridge.invoke("access:signIn")); if (r && !r.started) setProblem("A sign-in is already open. Finish it in your browser, or cancel it."); break; }
      case "test": case "retry": { const r = await call(() => bridge.invoke("access:test")); if (r) { take(r.view); setResult(r.message); } break; }
      case "open_account": await call(() => bridge.invoke("app:openLink", { url: USAGE_URL[provider] })); break;
      case "copy_diagnostics": await call(() => bridge.invoke("app:copy", { text: [result?.details, view.message.details].filter(Boolean).join("\n") })); break;
      case "cancel": await call(() => bridge.invoke("access:cancelSignIn")); break;
    }
  };
  // Switching service forgets how this Mac is connected to the current one, and a job started with one service can only be carried on by that service: so a switch from a set-up connection asks first.
  const choose = (p: "claude" | "openai") => { if (p === provider) return; setResult(null); if (view.mode !== null || view.connected) { setSwitchTo(p); return; } void doSwitch(p); };
  const doSwitch = async (p: "claude" | "openai") => { setSwitchTo(null); const v = await call(() => bridge.invoke("access:chooseProvider", { provider: p })); if (v) take(v); };
  const disconnect = async (forget = false) => {
    setResult(null);
    const r = await call(() => bridge.invoke("access:signOut", { forget }));
    if (!r) return;
    const v = await call(() => bridge.invoke("access:get")); if (v) take(v);
    if (provider === "openai") setResult({ id: "oai.signout", tone: r.revoked ? "ok" : "warn", title: r.revoked ? "ChatGPT is disconnected" : "ChatGPT is disconnected on this Mac", body: r.revoked ? "The saved sign-in was removed from this Mac and OpenAI was told to end it." : "The saved sign-in was removed from this Mac. OpenAI could not be reached to end it, so you may also want to remove this app in your ChatGPT settings.", actions: [], details: `revoked=${r.revoked}` });
    else setResult({ id: "signout", tone: "ok", title: "Claude is disconnected from this app", body: "Your Claude login on this Mac was not signed out, so Claude's own tools keep working.", actions: [], details: "claude=forgotten" });
  };
  const finishedSignIn = result && /signin\.ok$/.test(result.id); // the card below already says "connected": do not say it twice
  const plan = view.connected && view.plan ? `${view.plan.charAt(0).toUpperCase()}${view.plan.slice(1)} plan` : null;

  return (
    <div className="connect" data-testid="connect">
      {embedded ? null : <h1 className="page-title">Connect to {serviceName()}</h1>}
      {!signin && (
        <div className="row tabs" role="tablist" aria-label="AI service" data-testid="provider-choice">
          {(["claude", "openai"] as const).map((p) => <Button key={p} kind={provider === p ? "primary" : undefined} role="tab" aria-selected={provider === p} disabled={busy} onClick={() => choose(p)} data-testid={`tab-${p}`}>{NAMES[p]}</Button>)}
        </div>
      )}
      {provider === "openai" && !signin && <p className="muted small" data-testid="beta-note"><strong>Beta.</strong> Connecting to ChatGPT is new and has not been tried with many accounts yet. If something doesn't work, tell us what happened, or switch to Claude.</p>}
      {switchTo && (
        <Card role="alertdialog" aria-labelledby="switch-title" data-testid="switch-confirm">
          <h2 id="switch-title">Switch to {NAMES[switchTo]}?</h2>
          <p>This app will forget how it is connected to {name} and you will connect to {NAMES[switchTo]} instead. Your {name} sign-in stays where it is. A job that was started with {name} can only be carried on by {name}: to use {NAMES[switchTo]} for it, add the ad again as a new job.</p>
          <div className="row"><Button kind="primary" disabled={busy} onClick={() => void doSwitch(switchTo)}>Switch to {NAMES[switchTo]}</Button><Button disabled={busy} onClick={() => setSwitchTo(null)}>Stay with {name}</Button></div>
        </Card>
      )}
      {problem && <p role="alert" className="problem" data-testid="problem">{problem}</p>}
      {signin ? (
        <Card aria-live="polite" data-testid="signin">
          <Banner message={signin.message} busy={busy} handled={(id) => id === "cancel"} onAction={(id) => void act(id)} />
          {signin.link && <div className="link-box"><span className="label">If the page didn't open, use this link</span><code data-testid="signin-link">{signin.link}</code><Button onClick={() => void bridge.invoke("app:openLink", { url: signin.link! })}>Open the link</Button></div>}
          {signin.awaitingCode && (
            <form className="stack stack-12" onSubmit={(e) => { e.preventDefault(); if (code.trim()) void call(() => bridge.invoke("access:submitCode", { code: code.trim() })).then(() => setCode("")); }}>
              <Field id="signin-code" label="Code from your browser" value={code} onChange={setCode} spellCheck={false} />
              <div className="row"><Button type="submit" disabled={busy || !code.trim()}>Submit code</Button></div>
            </form>
          )}
        </Card>
      ) : view.connected ? (
        <Card className="connection-card" data-testid="connection-card" aria-label={`${name} connection`}>
          <div className="conn-status" data-testid="conn-status">
            <h2 className="conn-title">{provider === "openai" ? "Using ChatGPT plan" : "Using Claude plan"}</h2>
            <p>{view.message.body}</p>
            {plan && provider === "claude" && <p className="muted small">{plan}</p>}
          </div>
          <div className="row">
            <Button disabled={busy} onClick={() => void act("test")} data-testid="conn-test">Test connection</Button>
            <Button disabled={busy} onClick={() => void act("open_account")} data-testid="conn-usage">Manage usage</Button>
            <Button disabled={busy} onClick={() => void disconnect(false)} data-testid="conn-disconnect">Disconnect</Button>
            <Button disabled={busy} onClick={() => (provider === "openai" ? void disconnect(true) : void act("signin"))} data-testid="conn-other-account">Use a different account</Button>
          </div>
          <p className="muted small">{provider === "openai" ? "Disconnect removes the saved sign-in from this Mac. A different account forgets this one, so the next connect can use another." : "Disconnect only changes this app: your Claude login on this Mac is not signed out. A different account opens your browser to sign in again."}</p>
          <p className="muted small" data-testid="plan-line">{view.planLine}</p>
        </Card>
      ) : (
        <>
          <Banner message={view.message} busy={busy} handled={(id) => HANDLED.has(id)} onAction={(id) => void act(id)} />
          <p className="muted small" data-testid="plan-line">{view.planLine}</p>
        </>
      )}
      {result && !finishedSignIn && !signin && <Banner message={result} busy={busy} handled={(id) => HANDLED.has(id)} onAction={(id) => void act(id)} />}
    </div>
  );
}

// The one-time notice OpenAI's sign-in guidelines ask for after the FIRST ChatGPT sign-in: one sentence, a usage link, and a button to close it. It never blocks anything; once closed
// (saved on this Mac) it does not come back.
export function PlanNotice({ bridge, view, onView }: { bridge: CvAppBridge; view: AccessView | null; onView: (v: AccessView) => void }) {
  if (!view || !view.planNotice) return null;
  const close = async () => { await bridge.invoke("settings:set", { patch: { planNoticeDismissed: true } }); const r = await bridge.invoke("access:get"); if (r.ok) onView(r.data); };
  return (
    <div className="notice-slot" role="status" data-testid="plan-notice">
      <ABanner status="info" collapsible={false} title={<><strong>You're using your ChatGPT plan.</strong> Eligible requests count towards it.</>}
        endContent={<HStack gap={2}><Button kind="ghost" onClick={() => void bridge.invoke("app:openLink", { url: USAGE_URL.openai })} data-testid="plan-notice-usage">Manage usage</Button><Button onClick={() => void close()} data-testid="plan-notice-close">Got it</Button></HStack>} />
    </div>
  );
}
