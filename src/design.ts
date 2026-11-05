import { colorPicker } from "./picker";
// Shared by the note's design popup and the settings window.
export const FACTORY = {
  color: "#fff7a8", barColor: "", pattern: "plain", corners: "sharp", border: "none", shadow: false, opacity: 100,
  font: "Segoe UI", size: 14, lh: 1.15, ps: 0, w: 300, h: 300, autostart: false,
};

// Corrupt or missing JSON falls back to empty so a bad file can't blank the window.
export function parseJson(s: string | null): Record<string, unknown> {
  try { return JSON.parse(s ?? ""); } catch { return {}; }
}
export type Settings = typeof FACTORY;

const R = { sharp: "0px", soft: "8px", round: "20px" } as Record<string, string>;
const BW = { none: "0px", thin: "1px", thick: "3px" } as Record<string, string>;

export function applyDesign(n: HTMLElement, d: Settings) {
  const set = (k: string, v: string) => n.style.setProperty(k, v);
  set("--paper", d.color);
  if (d.barColor) set("--bar", d.barColor); else n.style.removeProperty("--bar");
  set("--op", d.opacity + "%");
  set("--r", R[d.corners] ?? R.soft);
  set("--bw", BW[d.border] ?? "0px");
  set("--font", `'${d.font.replace(/['\\]/g, "\\$&")}', 'Segoe UI'`);
  set("--size", d.size + "px");
  set("--lh", String(d.lh));
  set("--ps", d.ps + "px");
  n.dataset.pattern = d.pattern;
  n.classList.toggle("shadow", d.shadow);
}

const PRESETS = ["#fff7a8", "#ffd6e0", "#cdeac0", "#c7e3ff", "#e6d4f5", "#ffffff"];

function div(cls: string, ...kids: (HTMLElement | string)[]) {
  const e = document.createElement("div");
  e.className = cls;
  e.append(...kids);
  return e;
}

// Builds the design controls; they edit `d` in place and call `change` after each edit.
export function designForm(d: Settings, change: () => void): HTMLElement[] {
  const choice = (key: "pattern" | "corners" | "border" | "shadow", label: string, opts: [string | boolean, string][]) => {
    const btns = opts.map(([v, t]) => {
      const b = document.createElement("button");
      b.textContent = t;
      b.onclick = () => { (d[key] as any) = v; sync(); change(); };
      return { b, v };
    });
    const sync = () => btns.forEach(({ b, v }) => b.classList.toggle("on", d[key] === v));
    sync();
    return [div("lab", label), div("row", ...btns.map((x) => x.b))];
  };

  // A swatch button that opens the in-app picker below its row.
  const slot = div("");
  const pick = (get: () => string, set: (c: string) => void) => {
    const b = document.createElement("button");
    b.className = "sw";
    b.textContent = "+";
    const paint = () => { b.style.background = get(); };
    paint();
    b.onclick = () => {
      if (slot.firstChild) return slot.replaceChildren();
      slot.replaceChildren(colorPicker(get(), (c) => { set(c); paint(); change(); }, () => slot.replaceChildren()));
    };
    return b;
  };
  const custom = pick(() => d.color, (c) => { d.color = c; if (!d.barColor) bar.style.background = c; });
  const sw = PRESETS.map((c) => {
    const b = document.createElement("button");
    b.className = "sw";
    b.style.background = c;
    b.onclick = () => { d.color = c; custom.style.background = c; if (!d.barColor) bar.style.background = c; change(); };
    return b;
  });
  const bar = pick(() => d.barColor || d.color, (c) => { d.barColor = c; });
  const auto = Object.assign(document.createElement("button"), { textContent: "Auto" });
  auto.onclick = () => { d.barColor = ""; bar.style.background = d.color; change(); };

  const op = Object.assign(document.createElement("input"), { type: "range", min: 30, max: 100, value: d.opacity });
  const opv = document.createElement("span");
  opv.textContent = d.opacity + "%";
  op.oninput = () => { d.opacity = Number(op.value); opv.textContent = op.value + "%"; change(); };

  return [
    div("lab", "Color"), div("row", ...sw, custom),
    div("lab", "Top bar"), div("row", bar, auto), slot,
    ...choice("pattern", "Background", [["plain", "Plain"], ["lined", "Lined"], ["grid", "Grid"], ["dots", "Dots"]]),
    ...choice("corners", "Corners", [["sharp", "Sharp"], ["soft", "Soft"], ["round", "Round"]]),
    ...choice("border", "Border", [["none", "None"], ["thin", "Thin"], ["thick", "Thick"]]),
    ...choice("shadow", "Shadow", [[false, "Off"], [true, "On"]]),
    div("lab", "Opacity"), div("row", op, opv),
  ];
}
