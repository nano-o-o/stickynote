import { Editor } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { TaskList, TaskItem } from "@tiptap/extension-list";
import { TextStyle, FontFamily, FontSize, Color, BackgroundColor } from "@tiptap/extension-text-style";
import { Extension, Mark } from "@tiptap/core";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { LogicalSize, PhysicalPosition } from "@tauri-apps/api/dpi";
import { colorPicker } from "./picker";
import { FACTORY, applyDesign, designForm, field, parseJson } from "./design";

const id = new URLSearchParams(location.search).get("id")!;
const win = getCurrentWindow();
type TitleStyle = { font?: string; size?: number; color?: string; b?: boolean; i?: boolean; u?: boolean; s?: boolean };
const note = { ...FACTORY, id, html: "", x: 0, y: 0, pinned: false, locked: false, title: "", ts: {} as TitleStyle };

let timer: number | undefined, deleted = false;
// Writes a pending save now (also called on blur so quitting from the tray can't drop edits).
function flush() {
  if (timer === undefined) return;
  clearTimeout(timer);
  timer = undefined;
  if (!deleted) invoke("save_note", { id, json: JSON.stringify(note) });
}
function save() {
  clearTimeout(timer);
  timer = window.setTimeout(flush, 400);
}

async function saveBounds() {
  if (await win.isMinimized()) return; // minimized bounds are -32000
  const [p, s] = await Promise.all([win.outerPosition(), win.outerSize()]);
  Object.assign(note, { x: p.x, y: p.y, w: s.width, h: s.height });
  save();
}

const stored = await invoke<string | null>("load_note", { id });
if (stored) Object.assign(note, parseJson(stored), { id });
else // a brand-new note starts from the user's defaults
  Object.assign(note, parseJson(await invoke<string | null>("load_settings")), { id });

const DEFAULT_FONT = "Segoe UI"; // fallback typeface
const $ = <T extends HTMLElement>(i: string) => document.getElementById(i) as T;
const noteEl = document.querySelector<HTMLElement>(".note")!;
applyDesign(noteEl, note);

// After the title box was last focused, the toolbar edits the title (one style for the whole title).
let titleMode = false;
const TKEY = { bold: "b", italic: "i", underline: "u", strike: "s" } as const;
const titleBox = $<HTMLInputElement>("title");

// Line and paragraph spacing live on paragraphs (and headings), stored as inline styles.
const Spacing = Extension.create({
  name: "spacing",
  addGlobalAttributes() {
    const attr = (css: string) => ({
      default: null,
      parseHTML: (el: HTMLElement) => (el.style as any)[css] || null,
      renderHTML: (a: any) => {
        const v = a[css === "lineHeight" ? "lineHeight" : "paraSpacing"];
        return v ? { style: `${css === "lineHeight" ? "line-height" : "margin-bottom"}:${v}` } : {};
      },
    });
    return [{ types: ["paragraph", "heading"], attributes: { lineHeight: attr("lineHeight"), paraSpacing: attr("marginBottom") } }];
  },
});

// Hides text on screen only (click the bar to reveal); the file keeps the real text.
const Censor = Mark.create({
  name: "censor",
  inclusive: false,
  parseHTML: () => [{ tag: "span[data-censor]" }],
  renderHTML: () => ["span", { "data-censor": "" }, 0],
  addCommands: () => ({ toggleCensor: () => ({ commands }: any) => commands.toggleMark("censor") }) as any,
});

// Alt+Up/Down moves the selected block(s) past their neighbour, climbing out of list items if needed.
const MoveLines = Extension.create({
  name: "moveLines",
  addKeyboardShortcuts() {
    const move = (dir: -1 | 1) => () => this.editor.commands.command(({ state, tr, dispatch }) => {
      const { $from, $to } = state.selection;
      const r = $from.blockRange($to);
      if (!r) return false;
      for (let d = r.depth; d >= 0; d--) {
        if (d + 1 > $from.depth || d + 1 > $to.depth) continue;
        const parent = $from.node(d), idx = dir < 0 ? $from.index(d) - 1 : $to.indexAfter(d);
        if (idx < 0 || idx >= parent.childCount) continue;
        const sib = parent.child(idx), start = $from.before(d + 1), end = $to.after(d + 1);
        if (dispatch) {
          if (dir < 0) tr.delete(start - sib.nodeSize, start).insert(end - sib.nodeSize, sib);
          else tr.delete(end, end + sib.nodeSize).insert(start, sib);
          dispatch(tr.scrollIntoView());
        }
        return true;
      }
      return false;
    });
    return { "Alt-ArrowUp": move(-1), "Alt-ArrowDown": move(1) };
  },
});

const editor = new Editor({
  element: document.getElementById("editor")!,
  extensions: [StarterKit, TextStyle, FontFamily, FontSize, Color, BackgroundColor, Spacing, Censor, MoveLines, TaskList, TaskItem.configure({ nested: true })],
  content: note.html,
  autofocus: "end",
  onUpdate: ({ editor }) => {
    note.html = editor.getHTML();
    save();
  },
  onTransaction: syncToolbar,
});

// Squiggles only while editing.
const pm = editor.view.dom as HTMLElement;
pm.spellcheck = pm === document.activeElement;
pm.addEventListener("focus", () => (pm.spellcheck = true));
pm.addEventListener("blur", () => (pm.spellcheck = false));

pm.addEventListener("click", (e) => (e.target as HTMLElement).closest("span[data-censor]")?.classList.toggle("shown"));

// Grow or shrink the window so the text just fits (width stays).
$("fit").onclick = () => {
  const ed = $("editor");
  pm.style.minHeight = "0"; // ProseMirror normally stretches to the editor height
  const delta = pm.offsetHeight + (ed.offsetHeight - ed.clientHeight + 12) - ed.clientHeight;
  pm.style.minHeight = "";
  win.setSize(new LogicalSize(innerWidth, Math.min(innerHeight + delta, screen.availHeight)));
};

function applyTitle() {
  const t = note.ts;
  Object.assign(titleBox.style, {
    fontFamily: t.font ? `'${t.font}', '${DEFAULT_FONT}'` : "", fontSize: t.size ? t.size + "px" : "",
    fontWeight: t.b ? "bold" : "", fontStyle: t.i ? "italic" : "", color: t.color ?? "",
    textDecoration: [t.u && "underline", t.s && "line-through"].filter(Boolean).join(" "),
  });
}
function syncToolbar() {
  if (titleMode) {
    const t = note.ts;
    document.querySelectorAll<HTMLElement>("[data-cmd]").forEach((b) =>
      b.classList.toggle("on", !!t[TKEY[b.dataset.cmd as keyof typeof TKEY]]));
    const f = t.font ?? DEFAULT_FONT;
    $("font-btn").textContent = f;
    $("font-btn").style.fontFamily = `'${f}', '${DEFAULT_FONT}'`;
    const sz = $<HTMLInputElement>("size");
    if (document.activeElement !== sz) sz.value = String(t.size ?? 12);
    return;
  }
  document.querySelectorAll<HTMLElement>("[data-cmd]").forEach((b) =>
    b.classList.toggle("on", editor.isActive(b.dataset.cmd!)));
  const a = editor.getAttributes("textStyle");
  const font = (a.fontFamily as string | undefined)?.split(",")[0].replace(/['"]/g, "") ?? note.font;
  $("font-btn").textContent = font;
  $("font-btn").style.fontFamily = `'${font}', '${DEFAULT_FONT}'`;
  const size = $<HTMLInputElement>("size");
  if (document.activeElement !== size) size.value = String(parseFloat(a.fontSize ?? "") || note.size);
}

// Keep the editor selection when clicking toolbar buttons.
document.querySelector(".toolbar")!.addEventListener("mousedown", (e) => {
  if ((e.target as HTMLElement).tagName !== "INPUT") e.preventDefault();
});
document.querySelectorAll<HTMLElement>("[data-cmd]").forEach((b) =>
  b.addEventListener("click", () => {
    const c = b.dataset.cmd!;
    if (titleMode) {
      const k = TKEY[c as keyof typeof TKEY];
      if (k) { note.ts[k] = !note.ts[k]; applyTitle(); syncToolbar(); save(); }
      return;
    }
    editor.chain().focus()[("toggle" + c[0].toUpperCase() + c.slice(1)) as "toggleBold"]().run();
  }));

function setSize(n: number) {
  if (titleMode) { // the top bar is 24px tall, so titles stay small
    if (n >= 8 && n <= 16) { note.ts.size = n; applyTitle(); syncToolbar(); save(); }
    return;
  }
  if (n >= 1 && n <= 400) editor.chain().focus().setFontSize(n + "px").run();
}
const sizeBox = $<HTMLInputElement>("size");
const curSize = () => titleMode ? note.ts.size ?? 12 : parseFloat(editor.getAttributes("textStyle").fontSize ?? "") || note.size;
$("size-dec").onclick = () => setSize(curSize() - 1);
$("size-inc").onclick = () => setSize(curSize() + 1);
sizeBox.onchange = () => setSize(Number(sizeBox.value));
sizeBox.onkeydown = (e) => { if (e.key === "Enter") { setSize(Number(sizeBox.value)); editor.commands.focus(); } };

// Font dropdown: installed fonts via queryLocalFonts(), each row in its own typeface.
let families: string[] | undefined;
const panel = $("fonts"), list = $("font-list"), search = $<HTMLInputElement>("font-search");
async function listFonts() {
  families ??= [...new Set<string>((await (window as any).queryLocalFonts()).map((f: any) => f.family))].sort();
}
let savedSel = editor.state.selection; // opening the dropdown moves focus, so remember what to style
function renderFonts() {
  const q = search.value.toLowerCase(), all = families ?? [];
  const item = (f: string) => {
    const d = document.createElement("div");
    d.textContent = f;
    d.style.fontFamily = `'${f}', '${DEFAULT_FONT}'`;
    d.onmousedown = (e) => e.preventDefault();
    d.onclick = () => {
      panel.hidden = true;
      localStorage.setItem("recent-fonts", JSON.stringify([f, ...recents("fonts").filter((x) => x !== f)].slice(0, 5)));
      if (baseFont) {
        note.font = f; applyDesign(noteEl, note); save();
        buildPop("design"); pop.dataset.kind = "design"; pop.hidden = false;
        return;
      }
      if (titleMode) { note.ts.font = f; applyTitle(); syncToolbar(); save(); return; }
      editor.chain().focus().setTextSelection({ from: savedSel.from, to: savedSel.to }).setFontFamily(`'${f}', '${DEFAULT_FONT}'`).run();
    };
    return d;
  };
  const rec = q ? [] : recents("fonts").filter((f) => all.includes(f));
  const sep = Object.assign(document.createElement("div"), { textContent: "All fonts", className: "sep" });
  list.replaceChildren(...rec.map(item), ...(rec.length ? [sep] : []), ...all.filter((f) => f.toLowerCase().includes(q)).map(item));
}
let baseFont = false; // the dropdown is picking the note's base font (design popup) instead of styling text
async function openFonts(base: boolean) {
  baseFont = base;
  savedSel = editor.state.selection;
  panel.hidden = base ? false : !panel.hidden;
  pop.hidden = true;
  if (panel.hidden) return;
  if (!families) {
    try {
      await listFonts();
    } catch (err) {
      list.textContent = "Could not list fonts: " + err;
      return;
    }
  }
  search.value = "";
  renderFonts();
  search.focus();
}
$("font-btn").onclick = () => openFonts(false);
search.oninput = renderFonts;

// Shared popup: color/highlight palettes and line/paragraph spacing.
const pop = $("pop");
const PALETTES: Record<string, string[]> = {
  color: ["#222222", "#d9534f", "#e8833a", "#2e8b57", "#2a6fdb", "#8e44ad"],
  highlight: ["#fff176", "#ffb3b3", "#ffcc80", "#a5d6a7", "#90caf9", "#ce93d8"],
};
const SPACING = {
  lineHeight: { presets: [1, 1.15, 1.5, 2], min: 0.8, max: 4, step: 0.05, unit: "" },
  paraSpacing: { presets: [0, 4, 8, 16], min: 0, max: 100, step: 1, unit: "px" },
} as const;
const recents = (k: string): string[] => { try { return JSON.parse(localStorage.getItem("recent-" + k) ?? "[]"); } catch { return []; } };

// Drag handle so the popup can be moved off the text.
const handle = document.createElement("div");
handle.className = "drag";
handle.innerHTML = '<span>⠿</span><button class="x" title="Close">×</button>';
handle.querySelector<HTMLElement>(".x")!.onclick = () => { pop.hidden = true; editor.commands.focus(); };
handle.onpointerdown = (e) => {
  if ((e.target as HTMLElement).closest(".x")) return;
  handle.setPointerCapture(e.pointerId);
  const dx = e.clientX - pop.offsetLeft, dy = e.clientY - pop.offsetTop;
  handle.onpointermove = (m) => { pop.style.left = m.clientX - dx + "px"; pop.style.top = m.clientY - dy + "px"; fit(); };
  handle.onpointerup = () => { handle.onpointermove = null; };
};

// Keep the popup fully inside the note, also when its content grows.
function fit() {
  if (pop.hidden) return;
  const r = pop.getBoundingClientRect();
  const dx = Math.max(2, Math.min(r.left, innerWidth - r.width - 2)) - r.left;
  const dy = Math.max(2, Math.min(r.top, innerHeight - r.height - 2)) - r.top;
  if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return; // already inside; rewriting styles would re-trigger the observer
  pop.style.left = pop.offsetLeft + dx + "px";
  pop.style.top = pop.offsetTop + dy + "px";
}
new ResizeObserver(fit).observe(pop);

// Right-click shows the toolbar at the cursor (like Word's mini toolbar).
const tb = $("toolbar");
document.addEventListener("contextmenu", (e) => {
  e.preventDefault();
  if (note.locked) return;
  tb.classList.add("float");
  const { from, to } = editor.state.selection;
  const a = editor.view.coordsAtPos(from), b = editor.view.coordsAtPos(to);
  const r = tb.getBoundingClientRect();
  // Sit above the selection so it never covers the text; below it when there is no room above.
  const top = a.top - r.height - 4 >= 2 ? a.top - r.height - 4 : b.bottom + 4;
  tb.style.left = Math.max(2, Math.min(a.left, innerWidth - r.width - 2)) + "px";
  tb.style.top = Math.max(2, Math.min(top, innerHeight - r.height - 2)) + "px";
});
const unfloat = () => { tb.classList.remove("float"); tb.style.left = tb.style.top = ""; }; // inline left/top would override the docked position
document.addEventListener("mousedown", (e) => {
  const t = e.target as HTMLElement;
  if (!t.closest("#toolbar, #pop, #fonts")) unfloat();
}, true);

function setPara(key: string, value: string) {
  editor.chain().focus().command(({ tr, state }) => {
    state.doc.nodesBetween(state.selection.from, state.selection.to, (n, pos) => {
      if (n.type.name === "paragraph" || n.type.name === "heading") tr.setNodeMarkup(pos, undefined, { ...n.attrs, [key]: value });
    });
    return true;
  }).run();
}

function applyColor(kind: string, c: string | null) {
  if (titleMode) {
    if (kind === "color") { note.ts.color = c ?? undefined; applyTitle(); save(); }
    return;
  }
  const ch = editor.chain().focus();
  if (kind === "color") (c ? ch.setColor(c) : ch.unsetColor()).run();
  else (c ? ch.setBackgroundColor(c) : ch.unsetBackgroundColor()).run();
  if (kind === "color") document.querySelector<HTMLElement>('[data-pop="color"]')!.style.setProperty("--c", c ?? "#222");
}

function row(...els: HTMLElement[]) {
  const r = document.createElement("div");
  r.className = "row";
  r.append(...els);
  return r;
}

const syncDims: (() => void)[] = []; // keep the size sliders in step with the window
window.addEventListener("resize", () => { if (!pop.hidden && pop.dataset.kind === "design") syncDims.forEach((f) => f()); });

function buildPop(kind: string) {
  if (kind === "design") {
    const dim = (label: string, min: number, max: number, cur: () => number, set: (n: number) => void) => {
      const r = Object.assign(document.createElement("input"), { type: "range", min, max });
      const n = Object.assign(document.createElement("input"), { type: "number", min, max });
      const sync = () => { r.value = n.value = String(Math.round(cur())); };
      r.oninput = () => { set(Number(r.value)); n.value = r.value; };
      n.onchange = () => { const v = Number(n.value); if (v >= min && v <= max) set(v); sync(); };
      n.onkeydown = (e) => { if (e.key === "Enter") n.onchange!(e as any); };
      syncDims.push(sync);
      sync();
      return [field(label, r, n, Object.assign(document.createElement("span"), { textContent: "px" }))];
    };
    const fontIn = Object.assign(document.createElement("button"), { textContent: note.font, className: "font-btn" });
    fontIn.style.fontFamily = `'${note.font}', '${DEFAULT_FONT}'`;
    fontIn.onclick = () => openFonts(true);
    const asDefault = Object.assign(document.createElement("button"), { textContent: "Use as default for new notes" });
    asDefault.onclick = async () => {
      const cur: any = parseJson(await invoke<string | null>("load_settings"));
      for (const k of Object.keys(FACTORY)) if (k !== "autostart") cur[k] = (note as any)[k];
      Object.assign(cur, { w: innerWidth, h: innerHeight });
      await invoke("save_settings", { json: JSON.stringify(cur) });
      asDefault.textContent = "Saved ✓";
      setTimeout(() => (asDefault.textContent = "Use as default for new notes"), 1500);
    };
    syncDims.length = 0;
    pop.replaceChildren(handle, ...designForm(note, () => { applyDesign(noteEl, note); save(); }),
      Object.assign(document.createElement("div"), { textContent: "Size & font", className: "sec" }),
      ...dim("Width", 160, Math.max(160, screen.availWidth), () => innerWidth, (v) => win.setSize(new LogicalSize(v, innerHeight))),
      ...dim("Height", 120, Math.max(120, screen.availHeight), () => innerHeight, (v) => win.setSize(new LogicalSize(innerWidth, v))),
      field("Font", fontIn), row(asDefault));
  } else if (kind === "color" || kind === "highlight") {
    const swatch = (c: string | null, label?: string) => {
      const b = document.createElement("button");
      b.className = "sw";
      b.style.background = c ?? "#d9d9d9";
      b.title = label ?? c ?? "";
      b.onclick = () => { applyColor(kind, c); pop.hidden = true; };
      return b;
    };
    const lab = (t: string) => Object.assign(document.createElement("div"), { textContent: t, className: "lab" });
    const plus = document.createElement("button");
    plus.className = "sw plus";
    plus.textContent = "+";
    plus.title = "Custom color";
    plus.onclick = () => pop.replaceChildren(handle, colorPicker(kind === "color" ? "#222222" : "#fff176", () => {}, (c) => {
      localStorage.setItem("recent-" + kind, JSON.stringify([c, ...recents(kind).filter((x) => x !== c)].slice(0, 6)));
      applyColor(kind, c);
      pop.hidden = true;
    }));
    const rec = recents(kind);
    const history = [lab("History:"), row(...(rec.length ? rec.map((c) => swatch(c)) : [Object.assign(swatch(null), { disabled: true })]))];
    const none = swatch(null, "No color");
    none.textContent = "×";
    if (kind === "color") {
      const def = swatch("#222222", "Default");
      def.onclick = () => { applyColor(kind, null); pop.hidden = true; };
      pop.replaceChildren(handle, lab("Default:"), row(def), lab("Colors:"), row(...PALETTES.color.map((c) => swatch(c)), plus), ...history);
    } else {
      const g = row(...PALETTES.highlight.map((c) => swatch(c)));
      g.classList.add("grid");
      const noneRow = row(none, plus);
      noneRow.classList.add("none");
      pop.replaceChildren(handle, g, noneRow, ...history);
    }
  } else {
    const s = SPACING[kind as keyof typeof SPACING];
    const para = editor.state.selection.$from.parent.attrs[kind] as string | null;
    const num = document.createElement("input");
    num.type = "number";
    Object.assign(num, { min: s.min, max: s.max, step: s.step });
    num.value = String(parseFloat(para ?? "") || (para === "0px" ? 0 : kind === "lineHeight" ? note.lh : note.ps));
    const apply = (v: number) => {
      if (!(v >= s.min && v <= s.max)) return;
      num.value = String(v);
      setPara(kind, v + s.unit);
    };
    num.onchange = () => apply(Number(num.value));
    num.onkeydown = (e) => { if (e.key === "Enter") { apply(Number(num.value)); pop.hidden = true; editor.commands.focus(); } };
    const presets = s.presets.map((p) => {
      const b = document.createElement("button");
      b.textContent = String(p);
      b.onclick = () => apply(p);
      return b;
    });
    pop.replaceChildren(handle, row(num), row(...presets));
  }
}

document.querySelectorAll<HTMLElement>("[data-pop]").forEach((b) =>
  b.addEventListener("click", () => {
    const open = pop.hidden || pop.dataset.kind !== b.dataset.pop;
    pop.hidden = !open;
    if (!open) return;
    panel.hidden = true;
    pop.dataset.kind = b.dataset.pop;
    buildPop(b.dataset.pop!);
  }));
// Keep the editor selection when clicking popup buttons.
pop.addEventListener("mousedown", (e) => { if ((e.target as HTMLElement).tagName !== "INPUT") e.preventDefault(); });

document.addEventListener("keydown", (e) => {
  if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === "n") { e.preventDefault(); $("new").click(); return; }
  if (e.key !== "Escape") return;
  if (tb.classList.contains("float")) { unfloat(); return; }
  if (!pop.hidden) { pop.hidden = true; editor.commands.focus(); return; }
  if (!confirmBox.hidden) { confirmBox.hidden = true; editor.commands.focus(); }
  else if (!panel.hidden) { panel.hidden = true; editor.commands.focus(); } else win.hide();
});

// Hold the middle button anywhere on the note to move it (startDragging needs the left button).
document.addEventListener("mousedown", (e) => { if (e.button === 1 && !(e.target as HTMLElement).closest("#toolbar, #pop, #fonts, #confirm")) e.preventDefault(); });
document.addEventListener("pointerdown", async (e) => {
  if (e.button !== 1 || (e.target as HTMLElement).closest("#toolbar, #pop, #fonts, #confirm")) return;
  const el = document.body, [sx, sy, k] = [e.screenX, e.screenY, devicePixelRatio];
  el.setPointerCapture(e.pointerId);
  const p = await win.outerPosition();
  const mv = (m: PointerEvent) => win.setPosition(new PhysicalPosition(p.x + Math.round((m.screenX - sx) * k), p.y + Math.round((m.screenY - sy) * k)));
  const up = () => { el.removeEventListener("pointermove", mv); el.removeEventListener("pointerup", up); };
  el.addEventListener("pointermove", mv);
  el.addEventListener("pointerup", up);
});

win.onMoved(saveBounds);
win.onResized(saveBounds);
saveBounds(); // writes the file for a brand-new note

function showPin() {
  if (!note.pinned) invoke("sink_note", { id }); // unpinned notes sit on the desktop, behind programs
  $("pin").classList.toggle("on", note.pinned);
}
showPin();
$("pin").onclick = () => { note.pinned = !note.pinned; showPin(); save(); };
function applyLock() {
  editor.setEditable(!note.locked);
  titleBox.readOnly = note.locked;
  noteEl.classList.toggle("locked", note.locked);
  $("lock").classList.toggle("on", note.locked);
  $("lock").title = note.locked ? "Unlock note" : "Lock note (read-only)";
  if (note.locked) { pop.hidden = true; panel.hidden = true; unfloat(); }
}
applyLock();
$("lock").onclick = () => { note.locked = !note.locked; applyLock(); save(); };
$("close").onclick = () => win.hide();
$("new").onclick = () => invoke("create_note", { x: note.x, y: note.y });
const confirmBox = $("confirm");
function deleteNote() {
  deleted = true; // blocks any pending or in-flight save from recreating the file
  clearTimeout(timer);
  invoke("delete_note", { id });
}
$("del").onclick = () => (editor.getText().trim() ? (confirmBox.hidden = false) : deleteNote());
$("confirm-yes").onclick = deleteNote;
$("confirm-no").onclick = () => { confirmBox.hidden = true; editor.commands.focus(); };

titleBox.value = note.title;
applyTitle();
titleBox.addEventListener("focus", () => { titleMode = true; syncToolbar(); });
pm.addEventListener("focus", () => { titleMode = false; syncToolbar(); });
titleBox.oninput = () => { note.title = titleBox.value; save(); };
titleBox.onkeydown = (e) => { if (e.key === "Enter") editor.commands.focus(); };

// Let the mouse wheel scroll the toolbar sideways.
$("toolbar").addEventListener("wheel", (e) => { $("toolbar").scrollLeft += e.deltaY; });

win.onFocusChanged(({ payload: focused }) => {
  if (!focused) flush();
  if (focused || note.pinned) return;
  // Focus can flicker while clicking; only sink if it is still lost afterwards.
  setTimeout(async () => { if (!(await win.isFocused()) && !note.pinned) invoke("sink_note", { id }); }, 250);
});
