import { invoke } from "@tauri-apps/api/core";
import { FACTORY, Settings, applyDesign, designForm, parseJson } from "./design";

const s: Settings = { ...FACTORY, ...parseJson(await invoke<string | null>("load_settings")) };
// Live sample note so the defaults can be judged without creating a note.
const prev = document.createElement("div");
prev.className = "pv";
prev.innerHTML = '<h3>Preview:</h3><div class="note"><div class="bar"><span class="sp"></span><span id="title">Title</span><span class="sp"></span></div><div class="ProseMirror" style="padding:6px 10px"><p>The quick brown fox jumps over the lazy dog.</p><p>A second paragraph.</p></div></div>';
// Shown at the real window size, shrunk to fit the preview area.
function paint() {
  const n = prev.lastElementChild as HTMLElement;
  applyDesign(n, s);
  n.style.width = s.w + "px";
  n.style.height = s.h + "px";
  (n.style as any).zoom = String(Math.min(1, 170 / s.h, (innerWidth - 40) / s.w));
}
const save = () => { paint(); return invoke("save_settings", { json: JSON.stringify(s) }); };

let fonts: string[] = [];
try {
  fonts = [...new Set<string>((await (window as any).queryLocalFonts()).map((f: any) => f.family))].sort();
} catch { /* the font box still accepts typed names */ }

function el<T extends HTMLElement>(tag: string, props: object = {}, ...kids: (HTMLElement | string)[]) {
  const e = Object.assign(document.createElement(tag), props) as T;
  e.append(...kids);
  return e;
}

// A number box that only commits values inside its range.
function num(label: string, key: "size" | "lh" | "ps" | "w" | "h", min: number, max: number, step = 1) {
  const i = el<HTMLInputElement>("input", { type: "number", min, max, step, value: s[key] });
  i.onchange = () => {
    const v = Number(i.value);
    if (v >= min && v <= max) { s[key] = v; save(); } else i.value = String(s[key]);
  };
  return [el("div", { className: "lab" }, label), el("div", { className: "row" }, i)];
}

function render() {
  const font = el<HTMLInputElement>("input", { type: "text", value: s.font });
  font.setAttribute("list", "fonts");
  font.onchange = () => { if (font.value.trim()) { s.font = font.value.trim(); save(); } else font.value = s.font; };
  const dl = el("datalist", { id: "fonts" }, ...fonts.map((f) => el("option", { value: f })));

  const auto = el<HTMLInputElement>("input", { type: "checkbox", checked: s.autostart });
  auto.onchange = () => { s.autostart = auto.checked; save(); };

  const reset = el("button", { textContent: "Reset to factory defaults" });
  reset.onclick = () => { Object.assign(s, FACTORY); save(); render(); };

  const status = el("div", { className: "lab" });
  const backup = el("button", { textContent: "Back up notes" });
  backup.onclick = async () => {
    try { status.textContent = await invoke<string>("backup_notes"); } catch (e) { status.textContent = "Backup failed: " + e; }
  };

  document.body.replaceChildren(
    prev,
    el("h3", {}, "Defaults for new notes"),
    ...designForm(s, save),
    el("div", { className: "lab" }, "Font"), el("div", { className: "row" }, font, dl),
    ...num("Font size (px)", "size", 1, 400),
    ...num("Line spacing", "lh", 0.8, 4, 0.05),
    ...num("Paragraph spacing (px)", "ps", 0, 100),
    ...num("Window width (px)", "w", 160, 2000),
    ...num("Window height (px)", "h", 120, 2000),
    el("h3", {}, "General"),
    el("label", {}, auto, " Start with Windows"),
    el("div", { className: "lab" }, ""), reset,
    el("div", { className: "lab" }, ""), backup, status,
  );
}
render();
paint();
window.addEventListener("resize", paint);
