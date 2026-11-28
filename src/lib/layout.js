import { html, raw } from "./html.js";

const FONTS =
  "https://fonts.googleapis.com/css2?family=BIZ+UDPGothic:wght@400;700&family=Shippori+Mincho+B1:wght@700&display=swap";

const CSP = [
  "default-src 'self'",
  "style-src 'self' https://fonts.googleapis.com",
  "font-src https://fonts.gstatic.com",
  "script-src 'self' https://challenges.cloudflare.com",
  "frame-src https://challenges.cloudflare.com",
  "img-src 'self' data: https:",
  "connect-src 'self'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const PUBLIC_NAV = [
  ["/", "自己紹介", "home"],
  ["/log", "活動記録", "log"],
  ["/links", "リンク", "links"],
];
const ADMIN_NAV = [
  ["/admin", "記事", "posts"],
  ["/admin/links", "リンク", "links"],
  ["/admin/requests", "申請", "requests"],
  ["/", "公開側へ", ""],
];

export function page(env, opts) {
  const {
    title = "",
    description = "",
    active = "",
    admin = false,
    body,
    status = 200,
    turnstile = false,
    badge = 0,
    logout = false,
  } = opts;
  const site = env.SITE_NAME || "rimdev";
  const owner = env.OWNER_NAME || site;

  const nav = (admin ? ADMIN_NAV : PUBLIC_NAV).map(
    ([href, label, key]) =>
      html`<a href="${href}"${key && key === active ? raw(' aria-current="page"') : ""}>${label}${
        key === "requests" && badge ? ` (${badge})` : ""
      }</a>`,
  );

  const doc = html`<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title ? `${title} - ${site}` : site}</title>
${description ? html`<meta name="description" content="${description}">` : ""}
${admin ? html`<meta name="robots" content="noindex">` : ""}
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="alternate" type="application/rss+xml" title="${site} 活動記録" href="/feed.xml">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="${FONTS}">
<link rel="stylesheet" href="/style.css">
</head>
<body>
<div class="frame">
<header class="rail">
<a class="mark" href="${admin ? "/admin" : "/"}">${site}</a>
${admin ? html`<p class="tag">管理</p>` : ""}
<nav aria-label="${admin ? "管理メニュー" : "メインメニュー"}">${nav}</nav>
${logout ? html`<form class="logout" method="post" action="/admin/logout"><button type="submit" class="sub">ログアウト</button></form>` : ""}
</header>
<div class="col">
<main>${body}</main>
<footer class="foot">
<p>© ${new Date().getFullYear()} ${owner}${admin ? "" : html` / <a href="/feed.xml">RSS</a>`}</p>
</footer>
</div>
</div>
${admin ? html`<script src="/admin.js"></script>` : ""}
${turnstile ? html`<script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script>` : ""}
</body>
</html>`;

  return new Response(doc.s, {
    status,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "content-security-policy": CSP,
      "x-content-type-options": "nosniff",
      "referrer-policy": "strict-origin-when-cross-origin",
      ...(admin ? { "cache-control": "no-store" } : {}),
    },
  });
}

export function notFound(env, admin = false) {
  return page(env, {
    title: "見つかりません",
    admin,
    status: 404,
    body: html`<h1>見つかりません</h1><p>このページは存在しないか、公開されていません。</p><p><a href="${
      admin ? "/admin" : "/"
    }">戻る</a></p>`,
  });
}
