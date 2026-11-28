export const nowIso = () => new Date().toISOString();

// 表示用の日付は日本時間(JST)で YYYY-MM-DD にそろえる
export function fmtDate(iso) {
  const d = new Date(new Date(iso).getTime() + 9 * 3600 * 1000);
  return d.toISOString().slice(0, 10);
}

// <input type="date"> の値(JSTの0時)を UTC の ISO 文字列にする。不正なら null
export function jstDateToIso(dateStr) {
  const d = new Date(`${dateStr}T00:00:00+09:00`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export const slugOk = (s) => /^[a-z0-9][a-z0-9-]{0,63}$/.test(s);

export function randomSlug() {
  const day = fmtDate(nowIso()).replaceAll("-", "");
  const r = [...crypto.getRandomValues(new Uint8Array(3))]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return `${day}-${r}`;
}

// 1行の入力: 改行・タブを空白にして長さを切る
export const cleanLine = (v, max) =>
  String(v ?? "").replace(/[\r\n\t]+/g, " ").trim().slice(0, max);

// http(s) の URL だけ通す。それ以外(javascript: など)は null
export function parseHttpUrl(v) {
  try {
    const u = new URL(String(v ?? "").trim());
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    return u.href.length <= 300 ? u.href : null;
  } catch {
    return null;
  }
}

export const redirect = (location, status = 303) =>
  new Response(null, { status, headers: { location } });
