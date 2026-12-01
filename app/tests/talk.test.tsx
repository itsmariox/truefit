// Talk and See and edit on My profile (renderer): the conversation, the card with the exact before and after, Save and "Not this", attaching several files, a stale suggestion, and removing a role.
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { App } from "../src/renderer/App.tsx";
import { Talk } from "../src/renderer/Talk.tsx";
import { createMockBridge } from "../src/renderer/preview/mock-bridge.ts";
import { PROFILE } from "../src/renderer/profile-messages.ts";
import type { CvAppBridge } from "../src/shared/contract.ts";
afterEach(() => cleanup());
const open = async (scenario = "jobs", bridge: CvAppBridge = createMockBridge(scenario)) => { render(<App bridge={bridge} />); fireEvent.click(await screen.findByRole("button", { name: "My profile" })); await screen.findByTestId("profile"); await screen.findByTestId("talk"); };
const say = (t: string) => { fireEvent.change(screen.getByTestId("talk-input"), { target: { value: t } }); fireEvent.click(screen.getByTestId("talk-send")); };
const T = PROFILE.talk;

describe("Talk", () => {
  it("is the default view, says what is sent (and that recordings stay on this Mac), and offers typing, dictation and attaching", async () => {
    await open(); expect(screen.getByTestId("view-talk").getAttribute("aria-pressed")).toBe("true"); expect(screen.getByTestId("talk-privacy").textContent).toBe(PROFILE.talk.privacy); expect(PROFILE.talk.privacy).toMatch(/earlier messages.*facts already in your profile.*text of files you attach.*Unrecognised details, including a personal website, may still be sent.*Recordings stay on this Mac\./);
    expect(screen.getByTestId("talk-input")).toBeTruthy(); expect(screen.getByTestId("talk-attach")).toBeTruthy(); expect(screen.getByLabelText(T.inputLabel)).toBeTruthy();
    expect(screen.getByText(T.note)).toBeTruthy(); // the chat never changes hard facts or preferences
  });
  it("a message gets a reply and a card with the exact before and after, including every achievement a removed job takes with it; nothing changes until Save", async () => {
    let saves = 0; const b = createMockBridge("jobs"); await open("jobs", { on: b.on, invoke: ((ch: string, r: any) => { if (ch === "profile:save") saves++; return (b.invoke as any)(ch, r); }) as never });
    say("At Acme I grew sign-ups by 40%.");
    const card = await screen.findByTestId("proposal-card"); expect(card.getAttribute("data-status")).toBe("pending");
    const chg = within(card).getAllByTestId("talk-change"); expect(chg[0].textContent).toContain("Sample achievement number 1 with a figure."); expect(chg[0].textContent).toContain("a 40% rise in sign-ups"); expect(chg[0].textContent).toContain(T.card.before); expect(chg[0].textContent).toContain(T.card.after);
    expect(chg[1].textContent).toContain(T.card.goWith(2)); expect(chg[1].textContent).toContain("Sample achievement number 3 with a figure.");
    expect(screen.getByTestId("talk-user").textContent).toContain("grew sign-ups"); expect(saves).toBe(0);
    fireEvent.click(screen.getByTestId("view-edit")); expect(screen.getAllByTestId("fact-bullet").length).toBeGreaterThan(2); // still the old facts
  });
  it("Save applies it and the page shows the stored profile; the card says Saved", async () => {
    await open(); say("At Acme I grew sign-ups by 40%."); fireEvent.click(await screen.findByTestId("proposal-save"));
    await waitFor(() => expect(screen.getByTestId("proposal-card").getAttribute("data-status")).toBe("saved")); expect(screen.getByTestId("proposal-card").textContent).toContain(T.card.saved);
    fireEvent.click(screen.getByTestId("view-edit")); await waitFor(() => expect(screen.getAllByTestId("fact-bullet").length).toBe(1)); expect(screen.getByTestId("fact-bullet").textContent).toContain("a 40% rise in sign-ups");
  });
  it("Not this throws the suggestion away and the conversation stays", async () => {
    await open(); say("Change something."); fireEvent.click(await screen.findByTestId("proposal-discard"));
    await waitFor(() => expect(screen.getByTestId("proposal-card").getAttribute("data-status")).toBe("discarded")); expect(screen.getByTestId("talk-user").textContent).toContain("Change something."); expect(screen.queryByTestId("proposal-save")).toBeNull();
  });
  it("a form edit after the suggestion makes Save refuse with the clear message, and nothing from the suggestion is written", async () => {
    await open(); say("At Acme I grew sign-ups by 40%."); await screen.findByTestId("proposal-save");
    fireEvent.click(screen.getByTestId("view-edit")); fireEvent.click(within(screen.getAllByTestId("fact-skill")[0]).getByRole("button", { name: PROFILE.see.editAria("Google Analytics") })); fireEvent.change(screen.getByLabelText(PROFILE.see.skill), { target: { value: "GA4" } }); fireEvent.click(screen.getByRole("button", { name: PROFILE.see.done }));
    fireEvent.click(screen.getByTestId("view-talk")); fireEvent.click(await screen.findByTestId("proposal-save"));
    await waitFor(() => expect(screen.getByTestId("proposal-card").getAttribute("data-status")).toBe("stale")); expect(screen.getByTestId("proposal-card").textContent).toContain(T.card.stale);
    fireEvent.click(screen.getByTestId("view-edit")); expect(screen.getAllByTestId("fact-bullet").length).toBeGreaterThan(2); expect(screen.getAllByTestId("fact-skill")[0].textContent).toContain("GA4");
  });
  it("several files can be attached at once; each shows as a chip that can be removed; the card says which file and part every new item came from, and what to check after saving", async () => {
    await open(); fireEvent.click(screen.getByTestId("talk-attach")); await waitFor(() => expect(screen.getAllByTestId("talk-file").length).toBe(2));
    fireEvent.click(screen.getByRole("button", { name: T.remove("cv-two.docx") })); expect(screen.getAllByTestId("talk-file").length).toBe(1);
    fireEvent.click(screen.getByTestId("talk-attach")); await waitFor(() => expect(screen.getAllByTestId("talk-file").length).toBe(3)); // (the pretend dialog hands the same two again)
    fireEvent.click(screen.getByTestId("talk-send"));
    const card = await screen.findByTestId("proposal-card"); expect(card.textContent).toContain("From cv-one.pdf, part 2 of 3"); expect(card.textContent).toContain(T.card.under(2)); expect(card.textContent).toContain(T.card.needsLook); expect(card.textContent).toContain("To look at after saving");
    expect(screen.getByTestId("talk-user").textContent).toContain("cv-one.pdf");
  });
  it("nothing is sent when there is nothing to send", async () => { await open(); expect((screen.getByTestId("talk-send") as HTMLButtonElement).disabled).toBe(true); });
});

describe("See and edit", () => {
  it("every item can be edited or removed (buttons are in the page for the keyboard, and the row takes focus); topic tags are hidden; items waiting for a look carry a tag", async () => {
    await open(); fireEvent.click(screen.getByTestId("view-edit"));
    const rows = screen.getAllByTestId("fact-bullet"); for (const r of rows) { expect(r.getAttribute("tabindex")).toBe("0"); expect(within(r).getAllByRole("button").map((x) => x.textContent)).toEqual([PROFILE.see.edit, PROFILE.see.remove]); }
    expect(screen.queryByText("email")).toBeNull(); expect(screen.getAllByTestId("needs-look").length).toBeGreaterThan(0);
  });
  it("removing a role first says how many achievements go with it; Keep it leaves everything; confirming removes the role", async () => {
    await open(); fireEvent.click(screen.getByTestId("view-edit")); const role = screen.getByTestId("fact-role");
    fireEvent.click(within(role).getAllByRole("button", { name: PROFILE.see.removeAria("Marketing Executive at Acme Retail") })[0]);
    expect(screen.getByTestId("role-confirm").textContent).toContain(PROFILE.see.confirmRole(4)); fireEvent.click(screen.getByRole("button", { name: PROFILE.see.confirmNo })); expect(screen.queryByTestId("role-confirm")).toBeNull(); expect(screen.getAllByTestId("fact-role").length).toBe(1);
    fireEvent.click(within(screen.getByTestId("fact-role")).getAllByRole("button", { name: PROFILE.see.removeAria("Marketing Executive at Acme Retail") })[0]); fireEvent.click(screen.getByTestId("role-confirm-yes"));
    expect(screen.queryAllByTestId("fact-role").length).toBe(0); expect(screen.queryAllByTestId("fact-bullet").length).toBe(0);
  });
  it("a role can be marked as the person's own project", async () => {
    let saved: any = null; const b = createMockBridge("jobs"); await open("jobs", { on: b.on, invoke: ((ch: string, r: any) => { if (ch === "profile:save") saved = r.profile; return (b.invoke as any)(ch, r); }) as never });
    fireEvent.click(screen.getByTestId("view-edit")); fireEvent.click(within(screen.getByTestId("fact-role")).getAllByRole("button", { name: PROFILE.see.editAria("Marketing Executive at Acme Retail") })[0]);
    fireEvent.click(screen.getByLabelText(PROFILE.rules.ownVenture)); expect(PROFILE.rules.ownVenture).toBe("This was my own project"); fireEvent.click(screen.getByRole("button", { name: PROFILE.see.done }));
    await waitFor(() => expect(saved?.roles[0].ownVenture).toBe(true), { timeout: 4000 }); expect(screen.getByTestId("fact-role").textContent).toContain(PROFILE.see.ownProject);
  });
});

describe("Talk and See and edit: stopping, a late reply, focus and blank values", () => {
  it("Stop while the forms are still being saved (before anything is sent) sends nothing and keeps the words", async () => {
    const calls: string[] = []; const b = createMockBridge("jobs"); let release: (v: boolean) => void = () => undefined;
    render(<Talk bridge={{ on: b.on, invoke: ((ch: string, r: any) => { calls.push(ch); return (b.invoke as any)(ch, r); }) as never }} prepare={() => new Promise<boolean>((res) => { release = res; })} onSaved={() => undefined} />);
    await screen.findByTestId("talk"); fireEvent.change(screen.getByTestId("talk-input"), { target: { value: "Words that must not be lost" } }); fireEvent.click(screen.getByTestId("talk-send"));
    fireEvent.click(await screen.findByTestId("talk-stop")); release(true); await waitFor(() => expect(screen.queryByTestId("talk-working")).toBeNull());
    expect(calls.includes("talk:send")).toBe(false); expect(calls.includes("talk:cancel")).toBe(true); expect((screen.getByTestId("talk-input") as HTMLTextAreaElement).value).toBe("Words that must not be lost");
  });
  it("a late profile:get after a Talk save does not revert what was typed in the meantime; the typed words are saved on top of the stored profile", async () => {
    const b = createMockBridge("jobs"); let hold = false, release: () => void = () => undefined; const saves: any[] = [];
    const bridge: CvAppBridge = { on: b.on, invoke: ((ch: string, r: any) => { if (ch === "profile:save") saves.push(structuredClone(r.profile)); if (ch === "profile:get" && hold) return new Promise((res) => { release = () => res((b.invoke as any)(ch, r)); }); return (b.invoke as any)(ch, r); }) as never };
    await open("jobs", bridge); say("At Acme I grew sign-ups by 40%."); const save = await screen.findByTestId("proposal-save");
    hold = true; fireEvent.click(save); await waitFor(() => expect(screen.getByTestId("proposal-card").getAttribute("data-status")).toBe("saved"));
    fireEvent.change(screen.getByLabelText("City"), { target: { value: "Bristol" } }); // typed while the page is still waiting for the stored profile
    hold = false; release(); await waitFor(() => expect(saves.some((p) => p.identity.city === "Bristol"), "the typed city is saved").toBe(true), { timeout: 4000 });
    expect((screen.getByLabelText("City") as HTMLInputElement).value).toBe("Bristol"); const last = saves.at(-1);
    expect(last.roles[0].bullets[0].text).toContain("40% rise in sign-ups"); // and the facts are the stored ones (the Talk change), not the page's old copy
  });
  it("every Add opens an editor with focus in its first box, so the keyboard goes on from there", async () => {
    await open(); fireEvent.click(screen.getByTestId("view-edit")); const S = PROFILE.see;
    for (const [add, label] of [[S.addRole, PROFILE.roles.title], [S.addSkill, S.skill], [S.addStudy, PROFILE.education.text], [S.addLanguage, PROFILE.dna.extras.language], [S.addCert, PROFILE.dna.extras.certName], [S.addProject, PROFILE.dna.extras.projectName]] as const) {
      fireEvent.click(screen.getByRole("button", { name: add })); await waitFor(() => expect((document.activeElement as HTMLElement | null)?.getAttribute("aria-label") ?? (document.activeElement as HTMLElement | null)?.getAttribute("placeholder")).toBe(label));
      fireEvent.click(screen.getByRole("button", { name: S.cancel }));
    }
    fireEvent.click(screen.getAllByTestId("add-bullet")[0]); await waitFor(() => expect((document.activeElement as HTMLTextAreaElement | null)?.placeholder).toBe(PROFILE.roles.bulletHint));
  });
  it("blank, space-only and invisible-character-only values are never saved, for every kind; Done stays off", async () => {
    const saves: any[] = []; const b = createMockBridge("jobs"); await open("jobs", { on: b.on, invoke: ((ch: string, r: any) => { if (ch === "profile:save") saves.push(structuredClone(r.profile)); return (b.invoke as any)(ch, r); }) as never });
    fireEvent.click(screen.getByTestId("view-edit")); const S = PROFILE.see, X = PROFILE.dna.extras, ZW = "\u200b\u200c\u2060 \t";
    const done = () => screen.getByRole("button", { name: S.done }) as HTMLButtonElement;
    fireEvent.click(screen.getByRole("button", { name: S.addSkill })); fireEvent.change(screen.getByLabelText(S.skill), { target: { value: ZW } }); expect(done().disabled).toBe(true); fireEvent.click(screen.getByRole("button", { name: S.cancel }));
    fireEvent.click(screen.getByRole("button", { name: S.addStudy })); fireEvent.change(screen.getByLabelText(PROFILE.education.text), { target: { value: ZW } }); expect(done().disabled).toBe(true); fireEvent.click(screen.getByRole("button", { name: S.cancel }));
    fireEvent.click(screen.getByRole("button", { name: S.addLanguage })); fireEvent.change(screen.getByLabelText(X.language), { target: { value: ZW } }); expect(done().disabled).toBe(true); fireEvent.click(screen.getByRole("button", { name: S.cancel }));
    fireEvent.click(screen.getByRole("button", { name: S.addCert })); fireEvent.change(screen.getByLabelText(X.certName), { target: { value: ZW } }); expect(done().disabled).toBe(true); fireEvent.click(screen.getByRole("button", { name: S.cancel }));
    fireEvent.click(screen.getByRole("button", { name: S.addProject })); fireEvent.change(screen.getByLabelText(X.projectName), { target: { value: "Real name" } }); fireEvent.change(screen.getByLabelText(X.projectText), { target: { value: ZW } }); expect(done().disabled).toBe(true); fireEvent.click(screen.getByRole("button", { name: S.cancel }));
    fireEvent.click(screen.getByRole("button", { name: S.addRole })); fireEvent.change(screen.getByLabelText(PROFILE.roles.title), { target: { value: "Boss" } }); fireEvent.change(screen.getByLabelText(PROFILE.roles.company), { target: { value: ZW } }); expect(done().disabled).toBe(true); fireEvent.click(screen.getByRole("button", { name: S.cancel }));
    fireEvent.click(screen.getAllByTestId("add-bullet")[0]); fireEvent.change(screen.getByPlaceholderText(PROFILE.roles.bulletHint), { target: { value: ZW } }); expect(done().disabled).toBe(true); fireEvent.click(screen.getByRole("button", { name: S.cancel }));
    fireEvent.change(screen.getByLabelText("City"), { target: { value: "York" } }); await waitFor(() => expect(saves.length).toBeGreaterThan(0), { timeout: 4000 }); // an unrelated save: nothing invisible rides along
    for (const p of saves) { const bad = (t: string) => !t.replace(/[\s\u200b-\u200d\u2060\ufeff]/g, ""); expect(p.skills.some((x: any) => bad(x.name))).toBe(false); expect(p.education.some((x: any) => bad(x.text))).toBe(false); expect((p.extras?.languages ?? []).some((x: any) => bad(x.name))).toBe(false); expect((p.extras?.certifications ?? []).some((x: any) => bad(x.name))).toBe(false); expect((p.extras?.projects ?? []).length).toBe(0); expect(p.roles.length).toBe(1); expect(p.roles[0].bullets.some((x: any) => bad(x.text))).toBe(false); }
  });
});
