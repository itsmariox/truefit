import "./csp-style-shim.ts"; // before anything else touches a style
import "./layers.css"; // first: declares the cascade-layer order
import "@astryxdesign/core/reset.css";
import "@astryxdesign/core/astryx.css";
import "./astryx-layer-rules.css";
import { createRoot } from "react-dom/client";
import type { ReactNode } from "react";
import { Theme } from "@astryxdesign/core/theme";
import type { CvAppBridge } from "../shared/contract.ts";
import { themes, defaultThemeSlug } from "../astryx-themes.ts";
import { App } from "./App.tsx";
import "./app.css";
import { initAppearance, useAppearance } from "./theme.ts";

declare global { interface Window { cvapp: CvAppBridge } }
// The Astryx theme (Neutral) in the mode the user chose: dark (the default), light, or follow the Mac (see theme.ts).
const AppTheme = ({ children }: { children: ReactNode }) => <Theme theme={themes[defaultThemeSlug]} mode={useAppearance()}>{children}</Theme>;
// In the real app the bridge comes from the preload script. In a plain browser during development (no bridge) a mock with sample scenarios is used so every screen can be looked at;
// `import.meta.env.DEV` is false in a build, so none of the preview code is part of the app.
async function start() {
  initAppearance(); // before the first paint: the last look the user chose
  let bridge = window.cvapp;
  if (!bridge && import.meta.env.DEV) document.documentElement.dataset.preview = ""; // the development preview has no Mac material behind it (see styles.css)
  if (!bridge && import.meta.env.DEV) bridge = (await import("./preview/mock-bridge.ts")).createMockBridge(new URLSearchParams(location.search).get("scenario") ?? "fresh");
  createRoot(document.getElementById("root")!).render(<AppTheme><App bridge={bridge} /></AppTheme>);
}
void start();
