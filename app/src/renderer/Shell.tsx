// The app's frame (design "Quiet, refined", 2026-11-19): the labelled rail and the job list on the Mac's translucent material, and the main area with its header (page name and the Claude status line) (design/DESIGN.md). History, My profile and the rest of Settings
// are labelled "coming soon" until their phases; New job shows the Connect screen until Claude is connected, then waits for 4f.
import { useCallback, useEffect, useState } from "react";
import type { AccessView, CvAppBridge, ProfileGate, UiJobRow } from "../shared/contract.ts";
import { Connect, PlanNotice } from "./Connect.tsx";
import { Avatar } from "@astryxdesign/core/Avatar";
import { Button as AButton } from "@astryxdesign/core/Button";
import { Heading } from "@astryxdesign/core/Heading";
import { HStack } from "@astryxdesign/core/HStack";
import { SideNav, SideNavHeading, SideNavItem, SideNavSection } from "@astryxdesign/core/SideNav";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { TopNav } from "@astryxdesign/core/TopNav";
import { VStack } from "@astryxdesign/core/VStack";
import { BrandMark, Button, Icon, JobRowButton } from "./ui.tsx";
import { JobDetail } from "./JobDetail.tsx";
import { NewJob } from "./NewJob.tsx";
import { Profile } from "./Profile.tsx";
import { UpdateBanner } from "./UpdateBanner.tsx";
import { History } from "./History.tsx";
import { SettingsPage, filterSections } from "./SettingsPage.tsx";
import { SETTINGS } from "./settings-messages.ts";
import { serviceName, setService } from "./service.ts";
import { PROFILE } from "./profile-messages.ts";
import { CARD, SHELL } from "./jobs-messages.ts";

type Page = "new" | "history" | "profile" | "settings";
const PAGES: { id: Page; label: string; icon: "compose" | "clock" | "user" | "gear" }[] = [
  { id: "new", label: "New job", icon: "compose" }, { id: "history", label: "History", icon: "clock" }, { id: "profile", label: "My profile", icon: "user" }, { id: "settings", label: "Settings", icon: "gear" },
];

export function Shell({ bridge, appName, startOn, onReplayGuide }: { bridge: CvAppBridge; appName: string; startOn?: { page: "new" | "profile"; importCv?: boolean }; onReplayGuide?: () => void }) {
  const [page, setPage] = useState<Page>(startOn?.page ?? "new");
  const [settingsSection, setSettingsSection] = useState<string>("ai"), [settingsQuery, setSettingsQuery] = useState("");
  const [view, setView] = useState<AccessView | null>(null);
  const [jobs, setJobsRaw] = useState<UiJobRow[]>([]), setJobs = (rows: UiJobRow[]) => setJobsRaw([...rows].sort((a, b) => b.created.localeCompare(a.created))), // newest first, always
    [selected, setSelected] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void bridge.invoke("jobs:list").then((r) => { if (live && r.ok) setJobs(r.data); });
    const off = bridge.on("jobs:changed", (p) => setJobs(p.rows));
    return () => { live = false; off(); };
  }, [bridge, view?.connected]);
  // Leaving My profile with unsaved changes asks first (the page would otherwise drop them silently).
  const [gate, setGate] = useState<ProfileGate | null>(null), [identity, setIdentity] = useState<string | undefined>(undefined);
  useEffect(() => { let live = true; void bridge.invoke("profile:get").then((r) => { if (live && r.ok) { setGate(r.data.gate); const n = (r.data.profile as { identity?: { name?: unknown } } | null)?.identity?.name; setIdentity(typeof n === "string" && n.trim() ? n.trim() : undefined); } }); return () => { live = false; }; }, [bridge, page]);
  const open = (id: string | null) => { setSelected(id); setPage("new"); };
  useEffect(() => {
    let live = true;
    void bridge.invoke("access:get").then((r) => { if (live && r.ok) { setService(r.data.provider); setView(r.data); } });
    const off = bridge.on("access:changed", (v) => { setService(v.provider); setView(v); });
    return () => { live = false; off(); };
  }, [bridge]);
  const onView = useCallback((v: AccessView) => { setService(v.provider); setView(v); }, []);
  // With a ChatGPT plan the guidelines ask for a visible "Using ChatGPT plan" while the plan pays for requests.
  const planInUse = !!view && view.provider === "openai" && view.mode === "subscription" && view.connected;
  const status = !view ? `Checking ${serviceName()}…` : planInUse ? "Using ChatGPT plan" : view.connected ? `${serviceName()} is connected` : `${serviceName()} is not connected`;
  const [jobQuery, setJobQuery] = useState("");
  const q = jobQuery.trim().toLowerCase(), shown = q ? jobs.filter((j) => j.title.toLowerCase().includes(q)) : jobs;
  const crumb = page === "new" ? (selected ? jobs.find((j) => j.id === selected)?.title ?? "" : PAGES[0].label) : PAGES.find((p) => p.id === page)!.label;
  const setHits = filterSections(settingsQuery);
  return (
    <HStack gap={0} className="window">
      <SideNav className="pages-nav" aria-label="Pages" header={<SideNavHeading heading={appName} icon={<BrandMark size={20} />} />}
        footer={undefined}>
        <SideNavSection title="Pages" isHeaderHidden>
          {PAGES.map((p) => <SideNavItem key={p.id} label={p.label} aria-label={p.label} icon={<Icon name={p.icon} />} isSelected={p.id === "new" ? page === "new" && !selected : page === p.id} onClick={() => { if (p.id === "new") open(null); else setPage(p.id); }} />)}
        </SideNavSection>
      </SideNav>
      {page === "settings" ? (
        <aside className="sidebar" aria-label="Settings sections">
          <Heading level={2} className="side-title">{SETTINGS.title}</Heading>
          <div className="side-search"><TextInput id="settings-search" type="search" label={SETTINGS.searchLabel} isLabelHidden placeholder={SETTINGS.searchLabel} startIcon={<Icon name="search" />} value={settingsQuery} onChange={(q) => { setSettingsQuery(q); const hits = filterSections(q); if (hits.length && !hits.some((x) => x.id === settingsSection)) setSettingsSection(hits[0].id); }} /></div>
          <ul className="set-nav">{setHits.map((x) => <li key={x.id}><AButton variant="ghost" label={x.label} icon={<Icon name={x.icon} />} className={`set-nav-item${settingsSection === x.id ? " selected" : ""}`} aria-current={settingsSection === x.id ? "true" : undefined} onClick={() => setSettingsSection(x.id)} /></li>)}</ul>
          {setHits.length === 0 && <Text type="supporting" className="side-empty" role="status">{SETTINGS.searchNone}</Text>}
        </aside>
      ) : (
        <aside className="sidebar" aria-label="Jobs">
          {jobs.length > 0 && <div className="side-search"><TextInput id="jobs-search" type="search" label={SHELL.searchJobs} isLabelHidden placeholder={SHELL.searchJobs} startIcon={<Icon name="search" />} value={jobQuery} onChange={setJobQuery} /></div>}
          <div className="side-scroll">
            {jobs.length === 0 && <Text type="supporting" className="side-empty">{CARD.listEmpty}</Text>}
            {jobs.length > 0 && shown.length === 0 && <Text type="supporting" className="side-empty" role="status">{SHELL.searchNone}</Text>}
            <JobGroup title={CARD.listNeeds} rows={shown.filter((j) => j.needsYou)} selected={page === "new" ? selected : null} onOpen={open} />
            <JobGroup title={CARD.listRecent} rows={shown.filter((j) => !j.needsYou)} selected={page === "new" ? selected : null} onOpen={open} />
          </div>
          {identity && <HStack gap={3} align="center" className="side-me"><Avatar name={identity} size="sm" /><span className="me-text"><Text type="label" maxLines={1}>{identity}</Text><Text type="supporting" maxLines={1}>{SHELL.stays}</Text></span></HStack>}
        </aside>
      )}
      <VStack gap={0} className="stage">
        <TopNav label="Top bar" className="topbar" heading={<Text type="label" maxLines={1} data-testid="crumb" className="crumb">{crumb}</Text>}
          endContent={<HStack gap={2} align="center">
            {planInUse && <AButton variant="ghost" size="sm" label="Manage usage" onClick={() => void bridge.invoke("app:openLink", { url: "https://chatgpt.com/settings/usage" })} data-testid="status-manage-usage" />}
            <AButton variant="secondary" size="sm" label={status} icon={<Icon name={view?.connected ? "check" : "warn"} />} className={`status ${view?.connected ? "status-ok" : "status-warn"}`} onClick={() => { setSettingsSection("ai"); setPage("settings"); }} data-testid="status-line" />
          </HStack>} />
        <UpdateBanner bridge={bridge} />
        <PlanNotice bridge={bridge} view={view} onView={onView} />
        <main className="main" data-testid="main" data-page={page}>
          {page === "new" && (selected ? <JobDetail bridge={bridge} id={selected} onOpenProfile={() => setPage("profile")} onOpen={open} /> : !(view && view.connected) ? <Connect bridge={bridge} initial={view} onView={onView} /> : gate && !gate.ok ? <ProfileSetup gate={gate} onOpen={() => setPage("profile")} /> : <NewJob bridge={bridge} onOpen={open} recent={jobs} />)}
          {page === "settings" && <SettingsPage bridge={bridge} view={view} onView={onView} section={settingsSection} onShowGuide={onReplayGuide} />}
          {page === "history" && <History bridge={bridge} onOpen={open} />}
          {page === "profile" && <Profile bridge={bridge} onGate={setGate} autoImport={startOn?.importCv} />}
        </main>
      </VStack>
    </HStack>
  );
}
const ProfileSetup = ({ gate, onOpen }: { gate: ProfileGate; onOpen: () => void }) => (
  <VStack gap={3} hAlign="center" className="empty" data-testid="profile-setup"><Heading level={1} type="display-2">{PROFILE.setup.title}</Heading><Text color="secondary">{PROFILE.setup.body}</Text><ul className="plain left">{gate.missing.map((m) => <li key={m}>{m.charAt(0).toUpperCase() + m.slice(1)}</li>)}</ul><Button kind="primary" onClick={onOpen}>{PROFILE.setup.open}</Button></VStack>
);
function JobGroup({ title, rows, selected, onOpen }: { title: string; rows: UiJobRow[]; selected: string | null; onOpen: (id: string) => void }) {
  if (rows.length === 0) return null;
  return (
    <section className="group" aria-label={title}><Heading level={2} className="group-title">{title}</Heading>
      <ul className="jobs">{rows.map((j) => <li key={j.id}><JobRowButton row={j} selected={selected === j.id} onOpen={onOpen} /></li>)}</ul>
    </section>
  );
}
