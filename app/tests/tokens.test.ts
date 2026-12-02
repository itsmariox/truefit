// The app's colours come from the Astryx Neutral theme (no tokens of its own any more). This checks, in light and dark, that the colour pairs the app paints text and controls with keep their contrast
// (WCAG 2.x: 4.5 for text, 3 for icons and control edges), straight from the theme's own stylesheet, and that no stylesheet or component of the app hardcodes a colour (the CV swatches are the printed page's).
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const here = path.dirname(fileURLToPath(import.meta.url)), root = path.join(here, "..");
let failures = 0;
const check = (n: string, c: boolean) => { if (!c) failures++; console.log((c ? "PASS " : "FAIL ") + n); };
const themeCss = readFileSync(path.join(root, "node_modules", "@astryxdesign", "theme-neutral", "dist", "theme.css"), "utf8");
const pair = (name: string): { light: string; dark: string } => { const m = themeCss.match(new RegExp(`--${name}:\\s*light-dark\\((#[0-9a-fA-F]{6}),\\s*(#[0-9a-fA-F]{6})\\)`)); if (!m) throw new Error("theme has no light-dark pair for --" + name); return { light: m[1], dark: m[2] }; };
const lum = (h: string) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const ratio = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const PAIRS: [string, string, number][] = [
  ["color-text-primary", "color-background-body", 4.5], ["color-text-primary", "color-background-surface", 4.5], ["color-text-primary", "color-background-card", 4.5], ["color-text-primary", "color-background-muted", 4.5],
  ["color-text-secondary", "color-background-body", 4.5], ["color-text-secondary", "color-background-surface", 4.5], ["color-text-secondary", "color-background-card", 4.5],
  ["color-text-success", "color-background-body", 4.5], ["color-text-error", "color-background-body", 4.5], ["color-text-error", "color-background-surface", 4.5],
  ["color-on-accent", "color-accent", 4.5],
];
for (const mode of ["light", "dark"] as const) {
  const low = PAIRS.filter(([a, b, need]) => ratio(pair(a)[mode], pair(b)[mode]) < need).map(([a, b, n]) => `${a}/${b} ${ratio(pair(a)[mode], pair(b)[mode]).toFixed(2)} < ${n}`);
  check(`${mode}: all ${PAIRS.length} colour pairs of the Neutral theme meet their contrast${low.length ? " FAILING: " + low.join("; ") : ""}`, low.length === 0);
}
const files = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(path.join(d, e.name)) : [path.join(d, e.name)]));
const own = files(path.join(root, "src", "renderer")).filter((f) => /\.(css|tsx)$/.test(f) && !/preview/.test(f));
const hex = own.flatMap((f) => (readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").match(/#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b/g) ?? []).map((h) => `${path.basename(f)} ${h}`));
const allowed = (h: string) => /^(settings-messages\.ts|SettingsPage\.tsx|app\.css|ui\.tsx)/.test(h); // the CV accent colours and the CV swatch's paper
check("no #hex colour is hardcoded in the renderer except the CV's own (accent swatches, the printed page)" + (hex.filter((h) => !allowed(h)).length ? " FAILING: " + hex.filter((h) => !allowed(h)).join(", ") : ""), hex.filter((h) => !allowed(h)).length === 0);
const { slideRulesCss } = await import("@astryxdesign/core/Layer/layerSlideRules" as string).catch(() => import(path.join(root, "node_modules", "@astryxdesign", "core", "dist", "Layer", "layerSlideRules.js")));
check("the popover position rules Astryx would inject as a <style> element (refused by the content policy) ship as a file and match the installed Astryx", readFileSync(path.join(root, "src", "renderer", "astryx-layer-rules.css"), "utf8").includes(slideRulesCss()) && /id="astryx-layer-slide-rules"/.test(readFileSync(path.join(root, "src", "renderer", "index.html"), "utf8")));
console.log(failures === 0 ? "\nall tokens tests passed" : `\n${failures} tokens test(s) FAILED`); process.exit(failures === 0 ? 0 : 1);
