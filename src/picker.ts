// In-app color picker (saturation/value square, hue slider, hex box) so it matches the popups.
const CSS = `
.cp { display: flex; flex-direction: column; gap: 6px; width: 190px; }
.cp .sv { position: relative; height: 110px; border: 1px solid rgba(0,0,0,.3); border-radius: 4px; cursor: crosshair; touch-action: none; }
.cp .dot { position: absolute; width: 10px; height: 10px; margin: -6px 0 0 -6px; border: 2px solid #fff; border-radius: 50%; box-shadow: 0 0 2px #000; pointer-events: none; }
.cp .hue { width: 100%; height: 12px; margin: 0; appearance: none; border-radius: 6px; background: linear-gradient(to right,#f00,#ff0,#0f0,#0ff,#00f,#f0f,#f00); }
.cp .hue::-webkit-slider-thumb { appearance: none; width: 8px; height: 16px; border: 2px solid #fff; border-radius: 3px; background: transparent; box-shadow: 0 0 2px #000; }
.cp .bot { display: flex; gap: 6px; }
.cp .hex { flex: 1; min-width: 0; font: inherit; }
`;

const clamp = (n: number) => Math.max(0, Math.min(1, n));

function toHex(h: number, s: number, v: number) {
  const f = (n: number) => {
    const k = (n + h / 60) % 6;
    return Math.round((v - v * s * Math.max(0, Math.min(k, 4 - k, 1))) * 255).toString(16).padStart(2, "0");
  };
  return "#" + f(5) + f(3) + f(1);
}

function toHsv(hex: string): [number, number, number] {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b), d = max - Math.min(r, g, b);
  const h = d === 0 ? 0 : max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, max === 0 ? 0 : d / max, max];
}

// onInput fires on every change; onOk (optional) adds an OK button.
export function colorPicker(initial: string, onInput: (c: string) => void, onOk?: (c: string) => void): HTMLElement {
  if (!document.getElementById("cp-css")) document.head.append(Object.assign(document.createElement("style"), { id: "cp-css", textContent: CSS }));
  let [h, s, v] = toHsv(/^#[0-9a-f]{6}$/i.test(initial) ? initial : "#ffffff");
  const el = (tag: string, cls: string, props: object = {}) => Object.assign(document.createElement(tag), { className: cls }, props);
  const box = el("div", "cp"), sv = el("div", "sv"), dot = el("div", "dot");
  const hue = el("input", "hue", { type: "range", min: 0, max: 360 }) as HTMLInputElement;
  const hex = el("input", "hex", { type: "text", maxLength: 7 }) as HTMLInputElement;
  const bot = el("div", "bot");
  sv.append(dot);
  bot.append(hex);
  box.append(sv, hue, bot);

  const show = () => {
    sv.style.background = `linear-gradient(to top,#000,transparent),linear-gradient(to right,#fff,hsl(${h} 100% 50%))`;
    dot.style.left = s * 100 + "%";
    dot.style.top = (1 - v) * 100 + "%";
    hue.value = String(h);
    hex.value = toHex(h, s, v);
  };
  const change = () => { show(); onInput(hex.value); };
  const move = (e: PointerEvent) => {
    const r = sv.getBoundingClientRect();
    s = clamp((e.clientX - r.left) / r.width);
    v = 1 - clamp((e.clientY - r.top) / r.height);
    change();
  };
  sv.onpointerdown = (e) => { sv.setPointerCapture(e.pointerId); sv.onpointermove = move; move(e); };
  sv.onpointerup = () => { sv.onpointermove = null; };
  hue.oninput = () => { h = Number(hue.value); change(); };
  hex.onchange = () => {
    const t = hex.value.startsWith("#") ? hex.value : "#" + hex.value;
    if (/^#[0-9a-f]{6}$/i.test(t)) { [h, s, v] = toHsv(t); change(); } else show();
  };
  if ("EyeDropper" in window) {
    const eye = el("button", "", { textContent: "💧", title: "Pick a color from the screen" });
    eye.onclick = async () => {
      try {
        hex.value = (await new (window as any).EyeDropper().open()).sRGBHex;
        hex.onchange!(new Event("change")); // reuse the hex box's parsing
      } catch { /* Esc cancels the dropper */ }
    };
    bot.append(eye);
  }
  if (onOk) {
    const ok = el("button", "", { textContent: "OK" });
    ok.onclick = () => onOk(hex.value);
    bot.append(ok);
  }
  show();
  return box;
}
