import { Editor } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { TaskList, TaskItem } from "@tiptap/extension-list";
import { TextStyle, FontFamily, FontSize } from "@tiptap/extension-text-style";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";

const id = new URLSearchParams(location.search).get("id")!;
const win = getCurrentWindow();
const note = { id, html: "", x: 0, y: 0, w: 300, h: 300 };

let timer: number | undefined;
function save() {
  clearTimeout(timer);
  timer = window.setTimeout(() => invoke("save_note", { id, json: JSON.stringify(note) }), 400);
}

async function saveBounds() {
  if (await win.isMinimized()) return; // minimized bounds are -32000
  const [p, s] = await Promise.all([win.outerPosition(), win.outerSize()]);
  Object.assign(note, { x: p.x, y: p.y, w: s.width, h: s.height });
  save();
}

const stored = await invoke<string | null>("load_note", { id });
if (stored) Object.assign(note, JSON.parse(stored));

const DEFAULT_FONT = "Segoe UI";
const DEFAULT_SIZE = 14;
const $ = <T extends HTMLElement>(i: string) => document.getElementById(i) as T;

const editor = new Editor({
  element: document.getElementById("editor")!,
  extensions: [StarterKit, TextStyle, FontFamily, FontSize, TaskList, TaskItem.configure({ nested: true })],
  content: note.html,
  autofocus: "end",
  onUpdate: ({ editor }) => {
    note.html = editor.getHTML();
    save();
  },
  onTransaction: syncToolbar,
});

function syncToolbar() {
  document.querySelectorAll<HTMLElement>("[data-cmd]").forEach((b) =>
    b.classList.toggle("on", editor.isActive(b.dataset.cmd!)));
  const a = editor.getAttributes("textStyle");
  const font = (a.fontFamily as string | undefined)?.split(",")[0].replace(/['"]/g, "") ?? DEFAULT_FONT;
  $("font-btn").textContent = font;
  $("font-btn").style.fontFamily = `'${font}', '${DEFAULT_FONT}'`;
  const size = $<HTMLInputElement>("size");
  if (document.activeElement !== size) size.value = parseFloat(a.fontSize ?? "") ? String(parseFloat(a.fontSize)) : String(DEFAULT_SIZE);
}

// Keep the editor selection when clicking toolbar buttons.
document.querySelector(".toolbar")!.addEventListener("mousedown", (e) => {
  if ((e.target as HTMLElement).tagName !== "INPUT") e.preventDefault();
});
document.querySelectorAll<HTMLElement>("[data-cmd]").forEach((b) =>
  b.addEventListener("click", () => {
    const c = b.dataset.cmd!;
    editor.chain().focus()[("toggle" + c[0].toUpperCase() + c.slice(1)) as "toggleBold"]().run();
  }));

function setSize(n: number) {
  if (n >= 1 && n <= 400) editor.chain().focus().setFontSize(n + "px").run();
}
const sizeBox = $<HTMLInputElement>("size");
const curSize = () => parseFloat(editor.getAttributes("textStyle").fontSize ?? "") || DEFAULT_SIZE;
$("size-dec").onclick = () => setSize(curSize() - 1);
$("size-inc").onclick = () => setSize(curSize() + 1);
sizeBox.onchange = () => setSize(Number(sizeBox.value));
sizeBox.onkeydown = (e) => { if (e.key === "Enter") { setSize(Number(sizeBox.value)); editor.commands.focus(); } };

// Font dropdown: installed fonts via queryLocalFonts(), each row in its own typeface.
let families: string[] | undefined;
const panel = $("fonts"), list = $("font-list"), search = $<HTMLInputElement>("font-search");
function renderFonts() {
  const q = search.value.toLowerCase();
  list.replaceChildren(...(families ?? []).filter((f) => f.toLowerCase().includes(q)).map((f) => {
    const d = document.createElement("div");
    d.textContent = f;
    d.style.fontFamily = `'${f}', '${DEFAULT_FONT}'`;
    d.onclick = () => {
      panel.hidden = true;
      editor.chain().focus().setFontFamily(`'${f}', '${DEFAULT_FONT}'`).run();
    };
    return d;
  }));
}
$("font-btn").onclick = async () => {
  panel.hidden = !panel.hidden;
  if (panel.hidden) return;
  if (!families) {
    try {
      const all = await (window as any).queryLocalFonts();
      families = [...new Set<string>(all.map((f: any) => f.family))].sort();
    } catch (err) {
      list.textContent = "Could not list fonts: " + err;
      return;
    }
  }
  search.value = "";
  renderFonts();
  search.focus();
};
search.oninput = renderFonts;

document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  if (!panel.hidden) { panel.hidden = true; editor.commands.focus(); } else win.hide();
});

win.onMoved(saveBounds);
win.onResized(saveBounds);
saveBounds(); // writes the file for a brand-new note
