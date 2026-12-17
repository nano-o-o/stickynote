import { colorPicker } from "./picker";
// Shared by the note's design popup and the settings window.
export const FACTORY = {
  color: "#fff7a8", barColor: "", pattern: "plain", corners: "sharp", border: "none", shadow: false, opacity: 100,
  font: "Segoe UI", size: 14, lh: 1.15, ps: 0, w: 300, h: 300, autostart: false, hideTitle: false, titleAlign: "center", textColor: "#222222", censorStyle: "bar",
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
  set("--tc", d.textColor);
  if (d.barColor) set("--bar", d.barColor); else n.style.removeProperty("--bar");
  set("--op", d.opacity + "%");
  set("--r", R[d.corners] ?? R.soft);
  set("--bw", BW[d.border] ?? "0px");
  set("--font", `'${d.font.replace(/['\\]/g, "\\$&")}', 'Segoe UI'`);
  set("--size", d.size + "px");
  set("--lh", String(d.lh));
  set("--ps", d.ps + "px");
  n.dataset.pattern = d.pattern;
  n.dataset.title = d.titleAlign;
  n.dataset.censor = d.censorStyle;
  n.classList.toggle("shadow", d.shadow);
  n.classList.toggle("no-title", d.hideTitle);
}

const PRESETS = ["#fff7a8", "#ffd6e0", "#cdeac0", "#c7e3ff", "#e6d4f5", "#ffffff"];

function div(cls: string, ...kids: (HTMLElement | string)[]) {
  const e = document.createElement("div");
  e.className = cls;
  e.append(...kids);
  return e;
}

const sec = (t: string) => div("sec", t);
// A label with its controls on the same line.
export const field = (label: string, ...kids: HTMLElement[]) => div("field", div("lab", label), div("row", ...kids));

// Builds the design controls; they edit `d` in place and call `change` after each edit.
export function designForm(d: Settings, change: () => void): HTMLElement[] {
  const choice = (key: "pattern" | "corners" | "border" | "shadow" | "hideTitle" | "titleAlign" | "censorStyle", label: string, opts: [string | boolean, string][]) => {
    const btns = opts.map(([v, t]) => {
      const b = document.createElement("button");
      b.textContent = t;
      b.onclick = () => { (d[key] as any) = v; sync(); change(); };
      return { b, v };
    });
    const sync = () => btns.forEach(({ b, v }) => b.classList.toggle("on", d[key] === v));
    sync();
    return [field(label, ...btns.map((x) => x.b))];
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
    b.onclick = () => setColor(c);
    return b;
  });
  function setColor(c: string) { d.color = c; custom.style.background = c; if (!d.barColor) bar.style.background = c; change(); }

  // Favorite colors, shared by every note and the settings window (up to 6; right-click removes).
  const favs = (): string[] => { try { return JSON.parse(localStorage.getItem("saved-colors") ?? "[]"); } catch { return []; } };
  const putFavs = (l: string[]) => { localStorage.setItem("saved-colors", JSON.stringify(l.slice(-6))); drawFavs(); };
  const favRow = div("row");
  function drawFavs() {
    const add = Object.assign(document.createElement("button"), { textContent: "Save current", title: "Add the note color to your saved colors" });
    add.onclick = () => putFavs([...favs().filter((x) => x !== d.color), d.color]);
    favRow.replaceChildren(...favs().map((c) => {
      const b = Object.assign(document.createElement("button"), { className: "sw", title: "Click to use, right-click to remove" });
      b.style.background = c;
      b.onclick = () => setColor(c);
      b.oncontextmenu = (e) => { e.preventDefault(); e.stopPropagation(); putFavs(favs().filter((x) => x !== c)); };
      return b;
    }), add);
  }
  drawFavs();
  const tc = pick(() => d.textColor, (c) => { d.textColor = c; });
  const bar = pick(() => d.barColor || d.color, (c) => { d.barColor = c; });
  const auto = Object.assign(document.createElement("button"), { textContent: "Auto" });
  auto.onclick = () => { d.barColor = ""; bar.style.background = d.color; change(); };

  const op = Object.assign(document.createElement("input"), { type: "range", min: 30, max: 100, value: d.opacity });
  const opv = document.createElement("span");
  opv.textContent = d.opacity + "%";
  op.oninput = () => { d.opacity = Number(op.value); opv.textContent = op.value + "%"; change(); };

  return [
    sec("Colors"),
    div("lab", "Color"), div("row", ...sw, custom),
    div("lab", "Saved colors"), favRow,
    field("Top bar", bar, auto), slot,
    field("Text color", tc),
    sec("Style"),
    ...choice("pattern", "Background", [["plain", "Plain"], ["lined", "Lined"], ["grid", "Grid"], ["dots", "Dots"]]),
    ...choice("corners", "Corners", [["sharp", "Sharp"], ["soft", "Soft"], ["round", "Round"]]),
    ...choice("border", "Border", [["none", "None"], ["thin", "Thin"], ["thick", "Thick"]]),
    ...choice("shadow", "Shadow", [[false, "Off"], [true, "On"]]),
    ...choice("censorStyle", "Censor", [["bar", "Bar"], ["blur", "Blur"]]),
    field("Opacity", op, opv),
    sec("Title"),
    ...choice("hideTitle", "Title", [[false, "Show"], [true, "Hide"]]),
    ...choice("titleAlign", "Position", [["left", "Left"], ["center", "Center"], ["right", "Right"]]),
  ];
}
