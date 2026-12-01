// The Talk handlers (My profile). A file reaches the model by ONE route: the person picks it in the open dialog, or drops it on the box (the preload reads the dropped File's real location and gives it to
// the main process, which answers with a token). The page only ever holds tokens; a path typed into a request is not a thing. Each file is read here, on this Mac, with the usual limits.
import { randomBytes } from "node:crypto";
import path from "node:path";
import type { Handlers } from "./ipc.ts";
import type { Host } from "./core/host.ts";
import type { TalkPick, TalkView } from "../shared/contract.ts";
import { readCvSource } from "../../../engine/src/cv-source.ts";
import { toUi } from "./handlers.ts";
import { PRIVACY_STOPPED_MESSAGE } from "../../../engine/src/access/runtime.ts";

const TOKEN_LIFE_MS = 15 * 60_000, MAX_PENDING = 30, EXT = new Set(["pdf", "docx", "txt", "md", "text"]), MAX_CHARS = 200_000;
export function createTalkHandlers(d: { host: Host; chooseCvFiles?: () => Promise<string[] | null>; now?: () => number }): { handlers: Pick<Handlers, "talk:get" | "talk:pick" | "talk:send" | "talk:cancel" | "talk:save" | "talk:discard">; registerDropped: (paths: unknown) => TalkPick } {
  const core = () => { const c = d.host.core(); if (!c) throw new Error("not ready"); return c; };
  let run: { stopped: boolean } | null = null; // the one message being read or answered right now (the page can stop it at any point)
  const now = d.now ?? Date.now, tokens = new Map<string, { file: string; name: string; at: number }>();
  const sweep = () => { for (const [k, v] of tokens) if (now() - v.at > TOKEN_LIFE_MS) tokens.delete(k); while (tokens.size > MAX_PENDING) tokens.delete(tokens.keys().next().value as string); };
  const register = (paths: unknown): TalkPick => {
    sweep(); const out: TalkPick = { files: [], refused: [] };
    for (const f of Array.isArray(paths) ? paths.slice(0, 12) : []) {
      if (typeof f !== "string" || !path.isAbsolute(f) || f.includes("\0")) continue;
      const name = path.basename(f).slice(0, 120), ext = name.toLowerCase().split(".").pop() ?? "";
      if (!EXT.has(ext)) { out.refused.push({ name, reason: "unsupported" }); continue; }
      const token = randomBytes(12).toString("hex"); tokens.set(token, { file: f, name, at: now() }); out.files.push({ token, name });
    }
    return out;
  };
  const view = (): TalkView => core().talk.view() as TalkView;
  const handlers: Pick<Handlers, "talk:get" | "talk:pick" | "talk:send" | "talk:cancel" | "talk:save" | "talk:discard"> = {
    "talk:get": () => view(),
    "talk:pick": async (): Promise<TalkPick> => { const f = await d.chooseCvFiles?.(); return f && f.length ? register(f) : { files: [], refused: [] }; },
    "talk:send": async ({ text, tokens: ts }) => {
      const c = core(); if (run) return { status: "refused" as const, reason: "busy" as const, message: null, view: view() };
      const mine = (run = { stopped: false }); // from here until the answer, Stop works: while the files are read on this Mac as well as while the model is asked
      try {
        const files: { name: string; text: string }[] = [], refused: string[] = [];
        for (const t of ts) {
          if (mine.stopped) break;
          const e = tokens.get(t); tokens.delete(t); if (!e || now() - e.at > TOKEN_LIFE_MS) { refused.push("a file you attached is no longer available; attach it again"); continue; }
          const r = await readCvSource(e.file);
          if (mine.stopped) break;
          if (!r.ok) { refused.push(`${e.name}: ${r.reason === "too_big" ? "this file is too large" : r.reason === "unsupported" ? "this kind of file can't be read" : r.reason === "empty" ? "there is no text in this file" : "this file can't be read"}`); continue; }
          if (r.text.length > MAX_CHARS) { refused.push(`${e.name}: this file is too long (over 200,000 characters)`); continue; }
          files.push({ name: e.name, text: r.text });
        }
        if (mine.stopped) return { status: "refused" as const, reason: "cancelled" as const, message: null, view: view() };
        if (refused.length && !files.length && !text.trim()) return { status: "refused" as const, reason: "file" as const, message: { id: "talk.file", tone: "warn" as const, title: "Nothing was attached", body: refused.join(". ") + ".", actions: [], details: "" }, view: view() };
        const r = await c.talk.send({ text, files, skipped: refused, stopped: () => mine.stopped });
        if (r.ok) return { status: "ok" as const, view: view() };
        const message = r.reason === "privacy" ? { id: "talk.privacy", tone: "error" as const, title: "Nothing was sent", body: PRIVACY_STOPPED_MESSAGE, actions: [], details: "" } : r.reason === "claude" ? toUi(c.access.describePause(r.kind === "setup" || r.kind === "isolation" || r.kind === "other" ? "other" : (r.kind ?? "other"))) : null;
        return { status: "refused" as const, reason: r.reason, message, view: view() };
      } finally { run = null; }
    },
    "talk:cancel": () => { const had = !!run; if (run) run.stopped = true; const inner = core().talk.cancel(); return { cancelled: had || inner }; },
    "talk:save": ({ id }) => {
      const c = core(), r = c.talk.save(id);
      if (!r.ok) return { status: "refused" as const, reason: r.reason, message: r.message, view: view() };
      return { status: "saved" as const, already: r.already, saved: r.saved, profile: (c.profile.get() as unknown as Record<string, unknown>) ?? null, updatedAt: c.profile.updatedAt(), view: view() };
    },
    "talk:discard": ({ id }) => { const r = core().talk.discard(id); return { discarded: r.ok, message: r.message ?? null, view: view() }; },
  };
  return { handlers, registerDropped: register };
}
