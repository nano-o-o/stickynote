import { Editor } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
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
  const [p, s] = await Promise.all([win.outerPosition(), win.outerSize()]);
  Object.assign(note, { x: p.x, y: p.y, w: s.width, h: s.height });
  save();
}

const stored = await invoke<string | null>("load_note", { id });
if (stored) Object.assign(note, JSON.parse(stored));

new Editor({
  element: document.getElementById("editor")!,
  extensions: [StarterKit],
  content: note.html,
  autofocus: "end",
  onUpdate: ({ editor }) => {
    note.html = editor.getHTML();
    save();
  },
});

document.addEventListener("keydown", (e) => e.key === "Escape" && win.hide());

win.onMoved(saveBounds);
win.onResized(saveBounds);
saveBounds(); // writes the file for a brand-new note
