import { html, raw, esc } from "../lib/html.js";
import { page, notFound } from "../lib/layout.js";
import { renderMarkdown, plainExcerpt } from "../lib/markdown.js";
import { fmtDate, nowIso, cleanLine, parseHttpUrl, redirect } from "../lib/util.js";
import { ABOUT_MD } from "../content/about.js";

export async function handlePublic(request, env, url) {
  const { pathname } = url;
  const method = request.method;

  if (method === "GET" || method === "HEAD") {
    if (pathname === "/") return home(env);
    if (pathname === "/log") return logIndex(env);
    const m = pathname.match(/^\/log\/([a-z0-9][a-z0-9-]*)$/);
    if (m) return logPost(env, m[1]);
    if (pathname === "/links") return linksPage(env, url.origin, { applied: url.searchParams.has("applied") });
    if (pathname === "/feed.xml") return feed(env, url.origin);
    return notFound(env);
  }

  if (method === "POST" && pathname === "/links/apply") return applyLink(request, env, url);

  return new Response("Method Not Allowed", { status: 405 });
}

function logList(rows) {
  return html`<ol class="log">${rows.map((r) => {
    const d = fmtDate(r.created_at);
    return html`<li><time datetime="${d}">${d}</time><a href="/log/${r.slug}">${r.title}</a></li>`;
  })}</ol>`;
}

async function home(env) {
  const { results } = await env.DB.prepare(
    "SELECT slug, title, created_at FROM posts WHERE published = 1 ORDER BY created_at DESC LIMIT 5",
  ).all();

  return page(env, {
    active: "home",
    description: "rimsky-yamatov の自己紹介と活動記録。",
    body: html`<div class="prose">${raw(renderMarkdown(ABOUT_MD))}</div>
<section>
<h2>最近の活動記録</h2>
${results.length ? logList(results) : html`<p class="muted">まだ記事がありません。</p>`}
<p><a href="/log">活動記録の一覧</a></p>
</section>`,
  });
}

async function logIndex(env) {
  const { results } = await env.DB.prepare(
    "SELECT slug, title, created_at FROM posts WHERE published = 1 ORDER BY created_at DESC",
  ).all();

  const byYear = new Map();
  for (const r of results) {
    const y = fmtDate(r.created_at).slice(0, 4);
    if (!byYear.has(y)) byYear.set(y, []);
    byYear.get(y).push(r);
  }

  return page(env, {
    title: "活動記録",
    active: "log",
    description: "活動記録の一覧。",
    body: html`<h1>活動記録</h1>
${results.length
  ? [...byYear].map(([year, rows]) => html`<h2>${year}</h2>${logList(rows)}`)
  : html`<p class="muted">まだ記事がありません。</p>`}`,
  });
}

async function logPost(env, slug) {
  const post = await env.DB.prepare(
    "SELECT slug, title, body_md, created_at, updated_at FROM posts WHERE slug = ? AND published = 1",
  )
    .bind(slug)
    .first();
  if (!post) return notFound(env);

  const created = fmtDate(post.created_at);
  const updated = fmtDate(post.updated_at);

  return page(env, {
    title: post.title,
    active: "log",
    description: plainExcerpt(post.body_md),
    body: html`<article>
<h1>${post.title}</h1>
<p class="meta"><time datetime="${created}">${created}</time>${
      updated !== created ? html`(更新 <time datetime="${updated}">${updated}</time>)` : ""
    }</p>
<div class="prose">${raw(renderMarkdown(post.body_md))}</div>
</article>
<p><a href="/log">活動記録の一覧へ</a></p>`,
  });
}

export async function linksPage(env, origin, state = {}) {
  const { results } = await env.DB.prepare(
    "SELECT name, url, description, kind FROM links ORDER BY sort, id",
  ).all();
  const mine = results.filter((r) => r.kind === "link");
  const mutual = results.filter((r) => r.kind === "mutual");
  const v = state.values ?? {};
  const site = env.SITE_NAME || "rimdev";
  const sitekey = env.TURNSTILE_SITEKEY || "";

  const sites = (rows) =>
    html`<ul class="sites">${rows.map(
      (r) => html`<li><a class="name" href="${r.url}" rel="noopener">${r.name}</a>${
        r.description ? html`<span class="desc">${r.description}</span>` : ""
      }</li>`,
    )}</ul>`;

  return page(env, {
    title: "リンク",
    active: "links",
    description: "リンク集と相互リンク。",
    status: state.status ?? 200,
    turnstile: Boolean(sitekey),
    body: html`<h1>リンク</h1>
<section>
<h2>リンク集</h2>
${mine.length ? sites(mine) : html`<p class="muted">まだありません。</p>`}
</section>
<section>
<h2>相互リンク</h2>
${mutual.length ? sites(mutual) : html`<p class="muted">まだありません。</p>`}
</section>
<section id="apply">
<h2>相互リンクの申請</h2>
<p>相互リンクを希望される方は、先に下の情報でこのサイトへのリンクを貼ってから、フォームで申請してください。確認して問題なければ、このページに載せます。</p>
<pre class="apply-info">${site}
${origin}/</pre>
${state.applied ? html`<p class="note" role="status">申請を受け付けました。確認して、掲載できる場合にこのページへ載せます。</p>` : ""}
${state.error ? html`<p class="note err" role="alert">${state.error}</p>` : ""}
<form method="post" action="/links/apply">
<p class="hp" aria-hidden="true"><label>空のままにしてください<input type="text" name="hp_check" tabindex="-1" autocomplete="off"></label></p>
<div class="field"><label for="f-name">サイト名</label><input id="f-name" name="name" type="text" required maxlength="40" value="${v.name ?? ""}"></div>
<div class="field"><label for="f-url">サイトのURL</label><input id="f-url" name="url" type="url" required maxlength="300" placeholder="https://" value="${v.url ?? ""}"></div>
<div class="field"><label for="f-desc">ひとこと説明 <span class="hint">120字まで</span></label><input id="f-desc" name="description" type="text" maxlength="120" value="${v.description ?? ""}"></div>
<div class="field"><label for="f-contact">連絡先 <span class="hint">任意。確認で連絡が必要なときだけ使います</span></label><input id="f-contact" name="contact" type="text" maxlength="100" value="${v.contact ?? ""}"></div>
${sitekey ? html`<div class="field"><div class="cf-turnstile" data-sitekey="${sitekey}"></div></div>` : ""}
<button type="submit">申請する</button>
</form>
</section>`,
  });
}

const MAX_PENDING = 50;

async function verifyTurnstile(env, token, ip) {
  if (!env.TURNSTILE_SITEKEY) return true; // 未設定なら無効(ハニーポットと件数上限だけで守る)
  if (!env.TURNSTILE_SECRET || !token) return false; // 有効なのに秘密鍵がない場合は閉じる
  const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
    method: "POST",
    body: new URLSearchParams({ secret: env.TURNSTILE_SECRET, response: token, remoteip: ip ?? "" }),
  });
  const data = await res.json().catch(() => ({}));
  return data.success === true;
}

async function applyLink(request, env, url) {
  const form = await request.formData();
  const values = {
    name: cleanLine(form.get("name"), 40),
    url: String(form.get("url") ?? "").trim().slice(0, 300),
    description: cleanLine(form.get("description"), 120),
    contact: cleanLine(form.get("contact"), 100),
  };

  // ボットが埋めがちな隠し欄。埋まっていたら成功したふりをして捨てる
  if (form.get("hp_check")) return redirect("/links?applied=1#apply");

  const fail = (error) => linksPage(env, url.origin, { values, error, status: 400 });

  if (!values.name) return fail("サイト名を入力してください。");
  const href = parseHttpUrl(values.url);
  if (!href) return fail("URLは https:// または http:// で始まる形で入力してください。");
  values.url = href;

  const ok = await verifyTurnstile(
    env,
    form.get("cf-turnstile-response"),
    request.headers.get("cf-connecting-ip"),
  );
  if (!ok) return fail("確認(Turnstile)に通りませんでした。もう一度お試しください。");

  const pending = await env.DB.prepare("SELECT COUNT(*) AS c FROM link_requests").first();
  if (pending.c >= MAX_PENDING) return fail("いま申請が多く、受け付けを止めています。しばらくしてからお試しください。");

  const dup = await env.DB.prepare(
    "SELECT 1 AS x FROM links WHERE url = ?1 UNION SELECT 1 FROM link_requests WHERE url = ?1",
  )
    .bind(href)
    .first();
  if (dup) return fail("このURLはすでに登録または申請されています。");

  await env.DB.prepare(
    "INSERT INTO link_requests (name, url, description, contact, created_at) VALUES (?, ?, ?, ?, ?)",
  )
    .bind(values.name, href, values.description, values.contact, nowIso())
    .run();

  return redirect("/links?applied=1#apply");
}

async function feed(env, origin) {
  const { results } = await env.DB.prepare(
    "SELECT slug, title, body_md, created_at FROM posts WHERE published = 1 ORDER BY created_at DESC LIMIT 20",
  ).all();
  const site = env.SITE_NAME || "rimdev";

  const items = results
    .map(
      (r) => `<item>
<title>${esc(r.title)}</title>
<link>${origin}/log/${r.slug}</link>
<guid>${origin}/log/${r.slug}</guid>
<pubDate>${new Date(r.created_at).toUTCString()}</pubDate>
<description>${esc(renderMarkdown(r.body_md))}</description>
</item>`,
    )
    .join("\n");

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel>
<title>${esc(site)} 活動記録</title>
<link>${origin}/log</link>
<description>${esc(site)} の活動記録</description>
${items}
</channel></rss>`;

  return new Response(xml, { headers: { "content-type": "application/rss+xml; charset=utf-8" } });
}
