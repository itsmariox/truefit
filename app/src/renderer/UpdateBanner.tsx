// The update banner (under the top bar) and the "Updates" row in Settings > About. Both read what the main process found; neither makes a request of its own, and neither is given an address:
// the Download button only says "open it", and the main process opens the release it found (HTTPS, this project's releases only).
import { useEffect, useState } from "react";
import type { CvAppBridge, UiUpdate } from "../shared/contract.ts";
import { UPDATE } from "./update-messages.ts";
import { Banner as ABanner } from "@astryxdesign/core/Banner";
import { HStack } from "@astryxdesign/core/HStack";
import { Button, SettingRow } from "./ui.tsx";

export function useUpdate(bridge: CvAppBridge): UiUpdate | null {
  const [u, setU] = useState<UiUpdate | null>(null);
  useEffect(() => {
    let live = true;
    void bridge.invoke("updates:status").then((r) => { if (live && r.ok) setU(r.data); });
    const off = bridge.on("updates:changed", (s) => setU(s));
    return () => { live = false; off(); };
  }, [bridge]);
  return u;
}

// Dismissing hides it for this run only; the next start asks again.
export function UpdateBanner({ bridge }: { bridge: CvAppBridge }) {
  const u = useUpdate(bridge), [hidden, setHidden] = useState(false);
  if (!u || u.result !== "available" || !u.latest || hidden) return null;
  return (
    <div className="notice-slot" role="status" aria-label="Update" data-testid="update-banner">
      <ABanner status="info" container="card" collapsible={false} title={UPDATE.title(u.latest)} description={UPDATE.body}
        endContent={<HStack gap={2}><Button kind="primary" data-testid="update-download" onClick={() => void bridge.invoke("updates:open")}>{UPDATE.download}</Button><Button data-testid="update-later" onClick={() => setHidden(true)}>{UPDATE.later}</Button></HStack>} />
    </div>
  );
}

const at = (iso: string | null) => { const d = iso ? new Date(iso) : null; return d && Number.isFinite(d.getTime()) ? d.toLocaleString([], { dateStyle: "medium", timeStyle: "short" }) : ""; };
export function UpdateRow({ bridge }: { bridge: CvAppBridge }) {
  const u = useUpdate(bridge);
  const text = !u || u.result === "none" ? UPDATE.none : u.result === "available" ? UPDATE.available(u.latest ?? "", at(u.checkedAt)) : u.result === "failed" ? UPDATE.failed(at(u.checkedAt)) : UPDATE.upToDate(at(u.checkedAt));
  return <SettingRow title={UPDATE.aboutTitle} note={UPDATE.aboutNote}><span className="muted" data-testid="update-status">{text}</span></SettingRow>;
}
