// The page's content policy is `style-src 'self'` (no 'unsafe-inline', and it stays that way). The browser treats a write to `element.style.cssText` like an inline style attribute and refuses it under that policy,
// while writing each property through `style.setProperty` is allowed. A few of Astryx's runtime helpers (the hidden text-size probe the Theme keeps, the visually hidden live regions used for announcements) set their
// hidden styles through `cssText`. This shim makes `cssText` writes go through `setProperty`, one declaration at a time, so those helpers work and the policy is not loosened. Imported first in main.tsx.
const desc = Object.getOwnPropertyDescriptor(CSSStyleDeclaration.prototype, "cssText");
if (desc?.set && desc.get) {
  const get = desc.get;
  Object.defineProperty(CSSStyleDeclaration.prototype, "cssText", {
    configurable: true, enumerable: desc.enumerable, get,
    set(this: CSSStyleDeclaration, value: string) {
      for (const name of Array.from({ length: this.length }, (_, i) => this.item(i))) this.removeProperty(name);
      for (const part of String(value).split(";")) {
        const i = part.indexOf(":"); if (i < 1) continue;
        const name = part.slice(0, i).trim(), raw = part.slice(i + 1).trim(), important = /!\s*important$/i.test(raw);
        this.setProperty(name, important ? raw.replace(/!\s*important$/i, "").trim() : raw, important ? "important" : "");
      }
    },
  });
}
