import { html, raw, esc } from "../lib/html.js";
import { page, notFound } from "../lib/layout.js";
import { renderMarkdown, plainExcerpt } from "../lib/markdown.js";
import { fmtDate } from "../lib/util.js";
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
    body: html`<h1>リンク</h1>
<section>
<h2>リンク集</h2>
${mine.length ? sites(mine) : html`<p class="muted">まだありません。</p>`}
</section>
<section>
<h2>相互リンク</h2>
${mutual.length ? sites(mutual) : html`<p class="muted">まだありません。</p>`}
</section>`,
  });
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
