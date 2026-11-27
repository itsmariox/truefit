// The country and currency pickers: search by name, code and native name, quick-add chips with the person's own country first, removable chips, and the keyboard.
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { CountryPicker, CurrencyPicker } from "../src/renderer/Pickers.tsx";
import { PROFILE } from "../src/renderer/profile-messages.ts";
afterEach(cleanup);
function Host({ start = [] as string[], own = "ES" }) {
  const [v, setV] = useState(start), [c, setC] = useState("EUR");
  return <><CountryPicker id="cp" label="Countries" value={v} onChange={setV} ownCountry={own} words={PROFILE.pickers} /><CurrencyPicker id="cu" label="Currency" value={c} onChange={setC} words={{ search: "s", none: "n", results: PROFILE.pickers.results }} /><output data-testid="out">{v.join(",")}|{c}</output></>;
}
const out = () => screen.getByTestId("out").textContent;
describe("pickers", () => {
  it("the person's own country is the first quick-add chip, then EU/EEA, United Kingdom, United States, Canada; adding one removes its chip", () => {
    render(<Host />);
    const names = screen.getAllByRole("button", { name: /^Add / }).map((b) => b.getAttribute("aria-label"));
    expect(names).toEqual(["Add Spain", "Add EU/EEA", "Add United Kingdom", "Add United States", "Add Canada"]);
    fireEvent.click(screen.getByRole("button", { name: "Add Spain" })); expect(out()).toBe("ES|EUR"); expect(screen.queryByRole("button", { name: "Add Spain" })).toBeNull();
  });
  it("a code, an English name or a native name finds the country; Enter picks the highlighted one; arrows move", () => {
    render(<Host />); const box = screen.getByRole("combobox", { name: "Countries" });
    fireEvent.change(box, { target: { value: "Deutschland" } }); fireEvent.keyDown(box, { key: "Enter" }); expect(out()).toBe("DE|EUR");
    fireEvent.change(box, { target: { value: "es" } }); expect(screen.getAllByRole("option")[0].textContent).toContain("Spain"); fireEvent.keyDown(box, { key: "Enter" }); expect(out()).toBe("DE,ES|EUR");
    fireEvent.change(box, { target: { value: "unit" } }); fireEvent.keyDown(box, { key: "ArrowDown" }); expect(screen.getAllByRole("option")[1].getAttribute("aria-selected")).toBe("true"); fireEvent.keyDown(box, { key: "Escape" }); expect(screen.queryByRole("listbox")).toBeNull();
    fireEvent.change(box, { target: { value: "España" } }); expect(screen.queryAllByRole("option").length).toBe(0); expect(screen.getAllByText(PROFILE.pickers.none).length).toBeGreaterThan(0);
  });
  it("chips have labelled remove buttons and Backspace in the empty box removes the last chip", () => {
    render(<Host start={["GB", "US", "CA"]} />);
    fireEvent.click(screen.getByRole("button", { name: "Remove United States" })); expect(out()).toBe("GB,CA|EUR");
    fireEvent.keyDown(screen.getByRole("combobox", { name: "Countries" }), { key: "Backspace" }); expect(out()).toBe("GB|EUR");
  });
  it("the currency picker searches by name or code and sets an ISO code", () => {
    render(<Host />); const box = screen.getByRole("combobox", { name: "Currency" }); expect((box as HTMLInputElement).value).toContain("EUR");
    fireEvent.focus(box); fireEvent.change(box, { target: { value: "pound" } }); fireEvent.click(screen.getAllByRole("option")[0]); expect(out()).toBe("|GBP");
  });
});
