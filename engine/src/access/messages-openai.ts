// The words the user reads about OpenAI access (the ChatGPT plan). The same shape and rules as messages.ts, which stays the approved Claude catalogue: a short
// title, one or two plain sentences, the buttons that make sense, and a Details text for the technical part. The user never sees a raw error, an error code, a token, a key or an
// account detail. UK English. DRAFT wording: like the Claude catalogue it is the owner's to approve (see docs/OPENAI-BUILD-ISSUES.md).
import { redact } from "../checks.ts";
import { ACTION_LABELS, type ActionId, type Message, type PauseKind, type Tone } from "./messages.ts";
import type { AccessState, Mode } from "./state.ts";
import type { TestResult } from "./connect.ts";
import type { OpenAISignInEvent, OpenAISignInResult } from "./openai-signin.ts";

// The words on the buttons, where they differ from the Claude ones.
export const OPENAI_ACTION_LABELS: Record<ActionId, string> = { ...ACTION_LABELS,
  signin: "Continue with ChatGPT", reconnect: "Continue with ChatGPT again", open_account: "Manage usage" }; // "Continue with ChatGPT" and "Manage usage" are the wordings OpenAI's sign-in guidelines ask for

const detail = (...parts: (string | number | null | undefined)[]) => redact(parts.filter((p) => p !== null && p !== undefined && p !== "").join("; "), 300);
const M = (id: string, tone: Tone, title: string, body: string, actions: ActionId[], details: string): Message => ({ id, tone, title, body, actions, details });

export function describeOpenAIState(s: AccessState, _now: Date, extra: { details?: string } = {}): Message {
  const dt = (...p: (string | number | null | undefined)[]) => detail(`state=${s.kind}`, ...p, extra.details);
  switch (s.kind) {
    case "not_chosen": return M("oai.state.not_chosen", "info", "Connect ChatGPT", "Connect your own ChatGPT plan to get started. Your browser will open so you can approve it and allow this app to use your plan.", ["signin"], dt());
    case "not_connected": return M("oai.state.not_connected.subscription", "warn", "ChatGPT isn't connected", "Connect your ChatGPT account to get started. Your browser will open so you can approve it and allow this app to use your plan.", ["signin"], dt("mode=subscription"));
    case "connected": case "expiring_soon": return M("oai.state.connected", "ok", "Connected to ChatGPT", "Your ChatGPT plan is connected. Requests from this app count towards your plan's usage.", ["test", "open_account"], dt());
    case "expired": return M("oai.state.expired", "error", "ChatGPT needs you to connect again", "Your ChatGPT connection has ended, or it was removed in your ChatGPT settings. Nothing is lost: any job is paused, and you can press Resume after you connect again.", ["reconnect"], dt());
    case "subscription_refused": return M("oai.state.subscription_refused", "error", "ChatGPT won't let this app use your plan", "Your account, workspace or region doesn't allow it. Check with the person who runs your ChatGPT account.", ["open_account"], dt());
    case "account_problem": return M("oai.state.account", "error", "There's a problem with your OpenAI account", s.why === "billing" ? "OpenAI couldn't take a payment or your credit has run out. Fix it in your account, then try again. Your jobs are paused, not lost." : "Check your account with OpenAI, then try again. Your jobs are paused, not lost.", ["open_account", "retry"], dt(s.mode, s.why));
    case "limited": return M("oai.state.limited.subscription", "warn", "You've reached your ChatGPT usage limit", "Either your plan's limit or the limit set for this app has been reached. Check Usage in your ChatGPT settings, then press Resume later. Your jobs are paused, not lost.", ["open_account", "retry"], dt("mode=subscription"));
    case "unknown":
      return s.reason === "timeout" ? M("oai.state.unknown.timeout", "warn", "OpenAI didn't answer in time", "Check your internet connection, then try again.", ["retry"], dt(s.mode))
        : s.reason === "unreadable" ? M("oai.state.unknown.unreadable", "error", "Couldn't read your saved ChatGPT connection", "Your Mac wouldn't let the app read it. Make sure your Mac is unlocked, then try again, or connect ChatGPT again.", ["retry", "reconnect"], dt(s.mode))
        : M("oai.state.unknown.other", "warn", "Couldn't check your OpenAI connection", "Try again. If it keeps happening, copy the diagnostics and ask for help.", ["retry", "copy_diagnostics"], dt(s.mode, s.reason));
  }
}

export function describeOpenAIPause(kind: PauseKind, o: { now: Date; mode?: Mode | null; resetsAt?: string | null; details?: string; pausable?: boolean }): Message {
  const d = (...p: (string | number | null | undefined)[]) => detail(`pause=${kind}`, ...p, o.details);
  const safe = o.pausable === false ? "" : "Your job is paused and nothing is lost. ";
  switch (kind) {
    case "auth":
      return M("oai.pause.auth", "error", "ChatGPT needs you to connect again", `${safe}Connect ChatGPT again, then press Resume.`, ["reconnect", "resume"], d());
    case "rate_limit": return M("oai.pause.rate_limit", "warn", "You've reached your ChatGPT usage limit", `${safe}Check Usage in your ChatGPT settings, then press Resume later.`, ["open_account", "resume"], d());
    case "unavailable": return M("oai.pause.unavailable", "warn", "OpenAI couldn't be reached", `${safe}It may be an outage or your internet connection. Press Resume when it's back.`, ["resume"], d());
    case "account": return M("oai.pause.account", "error", "There's a problem with your OpenAI account or billing", `${safe}Fix it in your account, then press Resume.`, ["open_account", "resume"], d());
    case "timeout": return M("oai.pause.timeout", "warn", "OpenAI took too long to answer", `${safe}Press Resume to try again.`, ["resume"], d());
    case "setup": return M("oai.pause.setup", "error", "The app couldn't set OpenAI up properly", "Check the model names in the app's settings file, or copy the diagnostics and ask for help.", ["copy_diagnostics"], d());
    case "isolation": return M("oai.pause.isolation", "error", "A safety check stopped this job", "The connection wasn't the kind you chose, so nothing was sent. Copy the diagnostics and ask for help.", ["copy_diagnostics"], d());
    case "other": return M("oai.pause.other", "error", "Something went wrong", `${o.pausable === false ? "This job didn't finish. Try again; if it keeps happening, copy the diagnostics and ask for help." : "Your job is paused and nothing is lost. Press Resume to try again."}`, o.pausable === false ? ["retry", "copy_diagnostics"] : ["resume", "copy_diagnostics"], d());
  }
}

export function describeOpenAISignInEvent(e: OpenAISignInEvent): Message {
  switch (e.type) {
    case "starting": return M("oai.signin.starting", "info", "Opening your browser…", "A ChatGPT page will open so you can sign in and approve.", ["cancel"], "event=starting");
    case "link": return M("oai.signin.link", "info", "Approve in your browser", "If the page didn't open, use the link shown here. Come back to this window when you've approved.", ["cancel"], "event=link");
    case "waiting_for_browser": return M("oai.signin.waiting", "info", "Waiting for you to approve", "Approve in your browser and allow this app to use your ChatGPT plan, then come back here. This will update by itself.", ["cancel"], "event=waiting_for_browser");
    case "confirming": return M("oai.signin.confirming", "info", "Checking your sign-in…", "This takes a moment.", [], "event=confirming");
  }
}
export function describeOpenAISignInResult(r: OpenAISignInResult): Message {
  if (r.ok) return M("oai.signin.ok", "ok", "ChatGPT is connected", "You're using your ChatGPT plan. You can start a job now, and you can manage what this app may use in your ChatGPT settings, under Usage.", ["test"], "signin=ok");
  switch (r.reason) {
    case "cancelled": return M("oai.signin.cancelled", "info", "Connecting was cancelled", "Nothing was changed. Connect again whenever you're ready.", ["signin"], "signin=cancelled");
    case "denied": return M("oai.signin.denied", "info", "You didn't allow it", "Nothing was changed. Connect again if you change your mind.", ["signin"], "signin=denied");
    case "timeout": return M("oai.signin.timeout", "warn", "It took too long", "It wasn't approved in time. Start again and approve it in your browser.", ["signin"], "signin=timeout");
    case "plan_not_enabled": return M("oai.signin.plan_not_enabled", "warn", "Your ChatGPT plan can't be used yet", "You signed in, but this app wasn't allowed to use your ChatGPT plan, or your workspace doesn't allow it. Connect again and allow it.", ["signin"], "signin=plan_not_enabled");
    case "invalid_identity": return M("oai.signin.invalid_identity", "error", "That didn't match the connected account", "Truefit was connected to a different ChatGPT account on this Mac. To use another one, choose \"Use a different ChatGPT account\" first. If you didn't expect this, copy the diagnostics and ask for help.", ["copy_diagnostics"], "signin=invalid_identity");
    case "registration_incomplete": case "failed": return M("oai.signin.failed", "error", "The connection didn't work", "ChatGPT's sign-in page reported a problem. Try again; if it keeps happening, copy the diagnostics and ask for help.", ["signin", "copy_diagnostics"], `signin=${r.reason}`);
    case "not_runnable": return M("oai.signin.not_runnable", "error", "The sign-in couldn't start", "Check your internet connection and try again. If it keeps happening, copy the diagnostics and ask for help.", ["retry", "copy_diagnostics"], "signin=not_runnable");
    case "already_running": return M("oai.signin.already_running", "info", "A sign-in is already open", "Finish it in your browser, or cancel it and start again.", ["cancel"], "signin=already_running");
  }
}

export const describeOpenAITesting = (): Message => M("oai.signin.testing", "info", "Testing the connection…", "This takes a moment.", [], "event=testing");

export function describeOpenAITest(r: TestResult, o: { now: Date; mode: Mode }): Message {
  if (r.ok) return M("oai.test.ok", "ok", "OpenAI is working", "The test went through. You're ready to start a job.", [], detail("test=ok", r.ms));
  switch (r.kind) {
    case "access": return r.state ? describeOpenAIState(r.state, o.now, { details: r.why }) : M("oai.test.access", "error", "OpenAI didn't accept the connection", "Check your ChatGPT connection and try again.", ["retry"], detail("test=access", r.why));
    case "unreachable": return M("oai.test.unreachable", "warn", "Couldn't reach OpenAI", "It may be an outage or your internet connection. Try again in a minute.", ["retry"], detail("test=unreachable", r.why));
    case "mode_mismatch": return M("oai.test.mode_mismatch", "error", "A different connection than you chose was about to be used", "Nothing was sent. Copy the diagnostics and ask for help.", ["copy_diagnostics"], detail("test=mode_mismatch", r.why));
    case "not_started": return M("oai.test.not_started", "error", "The test couldn't start", "ChatGPT isn't connected on this Mac. Connect it first.", ["signin"], detail("test=not_started", r.why));
    case "other": return M("oai.test.other", "warn", "The test didn't work", "OpenAI answered with a problem we don't recognise. Try again; if it keeps happening, copy the diagnostics and ask for help.", ["retry", "copy_diagnostics"], detail("test=other", r.why));
  }
}
