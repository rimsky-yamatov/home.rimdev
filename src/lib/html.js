// 自動エスケープ付きの小さなHTMLテンプレート。
// html`<p>${userText}</p>` の値は自動でエスケープされ、
// raw() で包んだ値と html`` の結果だけがそのまま出力される。

class Raw {
  constructor(s) {
    this.s = s;
  }
}

export const raw = (s) => new Raw(String(s));

const MAP = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => MAP[c]);

function render(v) {
  if (v == null || v === false) return "";
  if (v instanceof Raw) return v.s;
  if (Array.isArray(v)) return v.map(render).join("");
  return esc(v);
}

export function html(strings, ...values) {
  let out = strings[0];
  for (let i = 0; i < values.length; i++) out += render(values[i]) + strings[i + 1];
  return new Raw(out);
}

export const toString = (v) => render(v);
