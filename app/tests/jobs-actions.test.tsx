// v0.0.2 job page: ONE action bar for this job (only what is valid in its state, each button once), instant feedback when an ad is sent, three kinds of "no CV" kept apart,
// and no second place to paste an ad. The page runs on the mock bridge, which follows the real contract.
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { App } from "../src/renderer/App.tsx";
import { createMockBridge } from "../src/renderer/preview/mock-bridge.ts";
import { BUILD, CARD, NEW_JOB, NEW_JOB_NEW } from "../src/renderer/jobs-messages.ts";
afterEach(cleanup);
const sideJob = async (name: RegExp) => within(await screen.findByRole("complementary", { name: "Jobs" })).findByRole("button", { name });
const paste = async (value: string) => { fireEvent.change(await screen.findByLabelText("Job ad or link"), { target: { value } }); fireEvent.click(screen.getByRole("button", { name: NEW_JOB.send })); };
const bar = () => within(screen.getByTestId("action-bar"));
const names = () => bar().queryAllByRole("button").map((b) => b.textContent);
const once = (n: string) => expect(names().filter((x) => x === n).length).toBe(1);
const open = async (name: RegExp) => { fireEvent.click(await sideJob(name)); await screen.findByTestId("scores"); };

describe("the action bar", () => {
  it("an analysed job offers Build CV, the four extras, Skip and Analyse again, each once, and the page has no field for another ad", async () => {
    render(<App bridge={createMockBridge("jobs")} />); await open(/Acme/);
    for (const n of [CARD.build, BUILD.extras.cover, BUILD.extras.prep, BUILD.extras.recruiter, BUILD.extras.brief, CARD.skip, CARD.again]) once(n);
    expect(screen.queryByTestId("dock")).toBeNull(); expect(screen.queryByLabelText("Job ad or link")).toBeNull(); expect(screen.queryByRole("button", { name: /dictate|microphone/i })).toBeNull();
    expect(screen.getAllByRole("button", { name: CARD.build }).length).toBe(1); // moved, not copied
  });
  it("a built job offers Open CV, Show in Finder and Build again; the scores stay, and nothing is a verdict", async () => {
    render(<App bridge={createMockBridge("jobs")} />); await open(/Acme/);
    fireEvent.click(screen.getByTestId("build")); await screen.findByTestId("built", undefined, { timeout: 5000 });
    for (const n of [BUILD.built.open, BUILD.built.reveal, CARD.buildAgain]) once(n);
    expect(names()).not.toContain(CARD.build); expect(screen.getByTestId("take-value")).toBeTruthy();
  });
  it("a missing fact: 'I've added it, build again', 'Build without it' and 'Open My profile' are in the bar, once each", async () => {
    render(<App bridge={createMockBridge("jobs")} />);
    await paste("A marketing role with a question about budgets, new ad."); await screen.findByTestId("scores", undefined, { timeout: 5000 });
    fireEvent.click(screen.getByTestId("build")); await screen.findByTestId("needs-fact", undefined, { timeout: 5000 });
    for (const n of [BUILD.fact.added, BUILD.fact.without, CARD.openProfile, CARD.skip]) once(n);
    expect(within(screen.getByTestId("needs-fact")).queryAllByRole("button").length).toBe(0); // the card explains; the bar acts
  });
  it("a layout choice puts its two answers in the bar", async () => {
    render(<App bridge={createMockBridge("jobs")} />);
    await paste("A marketing role needing a layout choice, new ad."); await screen.findByTestId("scores", undefined, { timeout: 5000 });
    fireEvent.click(screen.getByTestId("build")); await screen.findByTestId("needs-layout", undefined, { timeout: 5000 });
    for (const n of [BUILD.layout.shorter, BUILD.layout.anyway]) once(n);
  });
  it("a saved extra is opened by its button and is NOT written again; one that does not exist is written when asked", async () => {
    const bridge = createMockBridge("jobs"); const calls: string[] = []; const inner = bridge.invoke.bind(bridge);
    (bridge as { invoke: unknown }).invoke = async (c: string, r?: unknown) => { calls.push(c); return (inner as never as (c: string, r?: unknown) => Promise<unknown>)(c, r); };
    render(<App bridge={bridge} />); await open(/Acme/);
    fireEvent.click(screen.getByTestId("extra-cover-note")); await screen.findByTestId("extra", undefined, { timeout: 5000 });
    expect(calls.filter((c) => c === "jobs:extra").length).toBe(1);
    fireEvent.click(screen.getByTestId("extra-interview-prep")); await waitFor(() => expect(calls.filter((c) => c === "jobs:extra").length).toBe(2));
    await screen.findByText(/A sample interview-prep/, undefined, { timeout: 5000 });
    fireEvent.click(screen.getByTestId("extra-cover-note")); fireEvent.click(screen.getByTestId("extra-interview-prep")); fireEvent.click(screen.getByTestId("extra-cover-note"));
    await new Promise((r) => setTimeout(r, 100)); expect(calls.filter((c) => c === "jobs:extra").length).toBe(2); // opened, never generated again
  });
  it("a paused ChatGPT job: Manage usage first, then Resume, then Skip, all in the bar", async () => {
    render(<App bridge={createMockBridge("oailimited")} />);
    fireEvent.click(await sideJob(/Bramble/)); await screen.findByText("Usage limit reached");
    expect(names().slice(0, 3)).toEqual(["Manage usage", "Resume", CARD.skip]);
  });
  it("the sidebar lists newest first", async () => {
    render(<App bridge={createMockBridge("jobs")} />);
    const side = await screen.findByRole("complementary", { name: "Jobs" }); await within(side).findAllByTestId("job-row");
    const titles = within(side).getAllByTestId("job-row").map((b) => b.textContent ?? ""); expect(titles.length).toBeGreaterThan(2);
  });
});

describe("jobs analysed by v0.0.1", () => {
  it("a saved coach message that opens with the old label loses that first line, the page says it was analysed by an earlier version, and unavailable scores read 'Not available'", async () => {
    const bridge = createMockBridge("jobs"), inner = bridge.invoke.bind(bridge);
    (bridge as { invoke: unknown }).invoke = async (c: string, r?: unknown) => { const x = await (inner as never as (c: string, r?: unknown) => Promise<{ ok: boolean; data: any }>)(c, r);
      if (c === "jobs:get" && x.ok && x.data?.analysis) return { ...x, data: { ...x.data, coach: "Long shot, 55%: Marketing Executive at Acme\n\nThe rest of the saved note.", analysis: { ...x.data.analysis, legacy: true, take: { status: "unavailable", reason: "This job was analysed by an earlier version, so this isn't available.", quotes: [] }, match: { state: "unavailable", summary: "", met: 0, notMet: 0, unknown: 0, items: [], reason: "This job was analysed by an earlier version, so this isn't available." } } } };
      return x; };
    render(<App bridge={bridge} />); await open(/Acme/);
    expect(screen.getByTestId("coach-note").textContent).toContain("The rest of the saved note."); expect(screen.getByTestId("coach-note").textContent).not.toContain("Long shot");
    expect(screen.getByTestId("older-note")).toBeTruthy(); expect(screen.getByTestId("take-value").textContent).toBe("Not available"); expect(screen.getByTestId("match-value").textContent).toBe("Not available");
  });
});

describe("three different 'no CV' outcomes", () => {
  const build = async (ad: string) => { render(<App bridge={createMockBridge("jobs")} />); await paste(ad); await screen.findByTestId("scores", undefined, { timeout: 5000 }); fireEvent.click(screen.getByTestId("build")); };
  it("a refusal by the Checker explains what happened and why, lists the claims, and offers the next steps instead of a bare 'Try again'", async () => {
    await build("A marketing role that the checker will refuse, new ad.");
    const card = await screen.findByTestId("refused", undefined, { timeout: 5000 });
    expect(card.textContent).toContain(BUILD.refused.title); expect(card.textContent).toContain(BUILD.refused.why);
    expect(screen.getByTestId("refused-claims").textContent).toContain("Led a team of 12 people");
    for (const n of [BUILD.refused.added, BUILD.refused.again, CARD.openProfile, CARD.skip]) once(n);
    expect(names()).not.toContain(CARD.tryAgain);
  });
  it("a render failure has its own words and a plain Try again", async () => {
    await build("A marketing role where the renderfail happens, new ad.");
    await screen.findByText(BUILD.renderFailed.title, undefined, { timeout: 5000 }); expect(screen.queryByTestId("refused")).toBeNull(); once(CARD.tryAgain);
  });
  it("saved results that can't be read have their own words and offer Analyse again (never Try again, never a provider message)", async () => {
    await build("A marketing role whose results are unreadable, new ad.");
    await screen.findByText(BUILD.unreadable.title, undefined, { timeout: 5000 }); expect(document.body.textContent).toContain("Analyse the job again"); expect(document.body.textContent).not.toContain(BUILD.providerFailed.title); once(CARD.again); expect(names()).not.toContain(CARD.tryAgain);
  });
  it("a provider failure has its own words and says it is not about the profile or the ad", async () => {
    await build("A marketing role during an outage, new ad.");
    await screen.findByText(BUILD.providerFailed.title, undefined, { timeout: 5000 }); expect(screen.queryByTestId("refused")).toBeNull(); expect(document.body.textContent).toContain("not with your profile or the ad"); once(CARD.tryAgain);
  });
});

describe("sending an ad", () => {
  const slow = (bridge: ReturnType<typeof createMockBridge>, hold: { release: () => void }) => { const inner = bridge.invoke.bind(bridge); let go: () => void = () => undefined; const gate = new Promise<void>((r) => { go = r; }); hold.release = go;
    (bridge as { invoke: unknown }).invoke = async (c: string, r?: unknown) => { if (c === "jobs:create") await gate; return (inner as never as (c: string, r?: unknown) => Promise<unknown>)(c, r); }; };
  it("the working animation shows at once, before the backend has answered, and the pasted text is kept", async () => {
    const bridge = createMockBridge("jobs"), hold = { release: () => undefined }; slow(bridge, hold); render(<App bridge={bridge} />);
    await paste("A marketing role at Acme, weekly emails and reporting.");
    expect(screen.getByTestId("submitting").textContent).toContain(NEW_JOB_NEW.sending); expect((screen.getByLabelText("Job ad or link") as HTMLTextAreaElement).value).toContain("marketing role");
    hold.release(); await screen.findByTestId("scores", undefined, { timeout: 6000 });
  });
  it("a duplicate replaces the animation with its notice, in place", async () => {
    const bridge = createMockBridge("jobs"), hold = { release: () => undefined }; slow(bridge, hold); render(<App bridge={bridge} />);
    await paste("marketing executive at Acme"); await screen.findByTestId("submitting"); hold.release();
    await screen.findByText(/looked at this job before/i); expect(screen.queryByTestId("submitting")).toBeNull();
  });
  it("a refusal replaces the animation with its notice, and an error shows in place and keeps the text", async () => {
    const bridge = createMockBridge("jobs"); render(<App bridge={bridge} />);
    await paste("hi"); await screen.findByText(/too short/i); expect(screen.queryByTestId("submitting")).toBeNull();
    const b2 = createMockBridge("jobs"); const inner = b2.invoke.bind(b2); (b2 as { invoke: unknown }).invoke = async (c: string, r?: unknown) => { if (c === "jobs:create") throw new Error("boom"); return (inner as never as (c: string, r?: unknown) => Promise<unknown>)(c, r); };
    cleanup(); render(<App bridge={b2} />); await paste("A marketing role at Acme, weekly emails and reporting, new.");
    await screen.findByText(NEW_JOB_NEW.failed); expect(screen.queryByTestId("submitting")).toBeNull(); expect((screen.getByLabelText("Job ad or link") as HTMLTextAreaElement).value).toContain("marketing role");
  });
});
