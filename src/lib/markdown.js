import { Marked } from "marked";
import { esc } from "./html.js";

// 本文に直接書かれたHTMLはタグとして解釈せず、文字として表示する。
// リンクは http(s)・mailto・サイト内だけ、画像は https だけ通す。
const SAFE_HREF = /^(https?:|mailto:|\/|#)/i;

const md = new Marked({ gfm: true });

md.use({
  renderer: {
    html({ text }) {
      return esc(text);
    },
    link({ href, title, tokens }) {
      const inner = this.parser.parseInline(tokens);
      if (!SAFE_HREF.test(href)) return inner;
      const external = /^https?:/i.test(href);
      return `<a href="${esc(href)}"${title ? ` title="${esc(title)}"` : ""}${
        external ? ' rel="noopener noreferrer"' : ""
      }>${inner}</a>`;
    },
    image({ href, title, text }) {
      if (!/^https:/i.test(href)) return esc(text);
      return `<img src="${esc(href)}" alt="${esc(text)}"${
        title ? ` title="${esc(title)}"` : ""
      } loading="lazy">`;
    },
  },
});

export function renderMarkdown(src) {
  return md.parse(String(src ?? ""), { async: false });
}

// 検索結果やRSS用の短い説明文
export function plainExcerpt(src, max = 100) {
  return String(src ?? "")
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/[#>*`_~|[\]()!-]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}
