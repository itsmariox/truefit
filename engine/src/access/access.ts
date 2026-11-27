// The access service (phase 3c): reads the chosen mode from the settings, asks the free status check, remembers the last error,
// and answers `state()`. Everything it touches is passed in, so tests use fakes and the app shell passes the real settings, Keychain and bundled program.
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Db } from "../store/db.ts";
import { getSettings, setSettings } from "../store/settings-store.ts";
import type { SecretStore } from "../store/secrets.ts";
import { minimalEnv } from "../agents/options.ts";
import { checkLoginStatus, type StatusRunner } from "./status.ts";
import { planStatus, type PlanStore } from "./openai-plan.ts";
import { computeAccessState, isAccessError, stateFromError, type AccessState, type LastError, type Mode, type Provider } from "./state.ts";

export type AccessDeps = { db: Db; secrets: SecretStore; run: StatusRunner; plan?: PlanStore; now?: () => Date; env?: Record<string, string | undefined>; configDir?: string };

export function createAccess(d: AccessDeps) {
  const now = () => d.now?.() ?? new Date();
  let lastError: LastError | null = null;
  const settings = () => getSettings(d.db).settings;
  const provider = (): Provider => (settings()["ai.provider"] === "openai" ? "openai" : "claude");
  return {
    provider,
    async state(): Promise<AccessState> {
      const mode = (settings()["claude.mode"] as Mode | null) ?? null;
      const status = mode === "subscription"
        ? (provider() === "openai" ? (d.plan ? await planStatus(d.plan) : null) : await checkLoginStatus(d.run, minimalEnv(d.env ?? process.env, { configDir: d.configDir })))
        : null;
      return computeAccessState({ mode, now: now(), status, lastError });
    },
    // A failed call reports what it learned. Only errors about ACCESS are remembered (login, account, usage limit); an outage, an overloaded service or a wrong model
    // name pauses that job but does not change the access state. A remembered error is cleared by a success, a mode change and a finished sign-in, and a limit
    // lapses at its reset time (see computeAccessState).
    recordError(e: LastError): AccessState | null {
      if (!isAccessError(e)) return null;
      lastError = { ...e, recordedAt: e.recordedAt ?? now().toISOString() };
      const mode = (settings()["claude.mode"] as Mode | null) ?? null; return mode ? stateFromError(lastError, mode) : null;
    },
    recordSuccess() { lastError = null; },
    signedIn() { lastError = null; },                                                   // the sign-in flow (3d) calls this when it finishes
    chooseMode(mode: Mode | null) { lastError = null; return setSettings(d.db, { "claude.mode": mode }, now()); }, // the setting keeps its old name; it means "the chosen way to connect" for either service
    // Switching service forgets the chosen way to connect and any remembered error; each service keeps its own saved sign-in.
    chooseProvider(p: Provider) { lastError = null; return setSettings(d.db, { "ai.provider": p, "claude.mode": null }, now()); },
    lastError: () => lastError,
  };
}

// Where the bundled Claude program is. The packaged app (phase 4/10) passes its own unpacked path; here it is found next to the SDK in node_modules.
export function findBundledClaude(override?: string): string | null {
  if (override) return existsSync(override) ? override : null;
  let dir = path.dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 6; i++, dir = path.dirname(dir)) { const f = path.join(dir, "node_modules", "@anthropic-ai", `claude-agent-sdk-${process.platform}-${process.arch}`, "claude"); if (existsSync(f)) return f; }
  return null;
}
