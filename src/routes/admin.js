import { html, raw } from "../lib/html.js";
import { page, notFound } from "../lib/layout.js";
import { requireAdmin, sameOrigin, passwordMode, checkPassword, makeSession, sessionCookie, ipKey } from "../lib/auth.js";
import { renderMarkdown } from "../lib/markdown.js";
import {
  nowIso,
  fmtDate,
  jstDateToIso,
  slugOk,
  randomSlug,
  cleanLine,
  parseHttpUrl,
  redirect,
} from "../lib/util.js";

// ?msg=... で出す通知。[文面, エラーかどうか]
const FLASH = {
  saved: ["保存しました。"],
  deleted: ["削除しました。"],
  added: ["追加しました。"],
  approved: ["承認して、相互リンクに追加しました。"],
  rejected: ["却下しました。"],
  invalid: ["入力を確認してください。名前と、http(s) で始まるURLが必要です。", true],
  dup: ["そのURLはすでに登録されています。", true],
};

async function adminPage(env, opts) {
  const row = await env.DB.prepare("SELECT COUNT(*) AS c FROM link_requests").first();
  return page(env, { ...opts, admin: true, badge: row?.c ?? 0, logout: passwordMode(env) });
}

const flashNote = (key) => {
  const f = FLASH[key];
  return f ? html`<p class="note${f[1] ? " err" : ""}" role="status">${f[0]}</p>` : "";
};

export async function handleAdmin(request, env, url) {
  if (passwordMode(env) && (url.pathname === "/admin/login" || url.pathname === "/admin/logout")) {
    return loginRoutes(request, env, url);
  }

  const auth = await requireAdmin(request, env);
  if (auth instanceof Response) return auth;

  const method = request.method;
  const path = url.pathname;
  const read = method === "GET" || method === "HEAD";
  if (!read && method !== "POST") return new Response("Method Not Allowed", { status: 405 });
  if (!read && !sameOrigin(request, url)) return new Response("Forbidden", { status: 403 });

  const flash = url.searchParams.get("msg") ?? "";
  let m;

  if (read) {
    if (path === "/admin") return postsList(env, flash);
    if (path === "/admin/posts/new") {
      return adminPage(env, {
        title: "新しい記事",
        active: "posts",
        body: postForm({ title: "", slug: "", date: "", body_md: "", published: 0 }),
      });
    }
    if ((m = path.match(/^\/admin\/posts\/(\d+)$/))) return editPost(env, Number(m[1]), flash);
    if (path === "/admin/links") return linksAdmin(env, flash);
    if (path === "/admin/requests") return requestsAdmin(env, flash);
    return notFound(env, true);
  }

  if (path === "/admin/preview") {
    return new Response(renderMarkdown(await request.text()), {
      headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
    });
  }
  if (path === "/admin/posts") return savePost(request, env, null);
  if ((m = path.match(/^\/admin\/posts\/(\d+)$/))) return savePost(request, env, Number(m[1]));
  if ((m = path.match(/^\/admin\/posts\/(\d+)\/delete$/))) {
    await env.DB.prepare("DELETE FROM posts WHERE id = ?").bind(Number(m[1])).run();
    return redirect("/admin?msg=deleted");
  }
  if (path === "/admin/links") return saveLink(request, env, null);
  if ((m = path.match(/^\/admin\/links\/(\d+)$/))) return saveLink(request, env, Number(m[1]));
  if ((m = path.match(/^\/admin\/links\/(\d+)\/delete$/))) {
    await env.DB.prepare("DELETE FROM links WHERE id = ?").bind(Number(m[1])).run();
    return redirect("/admin/links?msg=deleted");
  }
  if ((m = path.match(/^\/admin\/requests\/(\d+)\/(approve|reject)$/))) {
    return decideRequest(env, Number(m[1]), m[2]);
  }
  return notFound(env, true);
}

/* ---------- 記事 ---------- */

async function postsList(env, flash) {
  const { results } = await env.DB.prepare(
    "SELECT id, title, published, created_at FROM posts ORDER BY created_at DESC",
  ).all();

  return adminPage(env, {
    title: "記事",
    active: "posts",
    body: html`<h1>記事</h1>
${flashNote(flash)}
<p><a class="btn" href="/admin/posts/new">新しい記事を書く</a></p>
${results.length
  ? html`<ol class="log">${results.map((r) => {
      const d = fmtDate(r.created_at);
      return html`<li><time datetime="${d}">${d}</time><span><a href="/admin/posts/${r.id}">${r.title}</a>${
        r.published ? "" : html`<span class="draft">下書き</span>`
      }</span></li>`;
    })}</ol>`
  : html`<p class="muted">まだ記事がありません。</p>`}`,
  });
}

function postForm(post, { error } = {}) {
  const isNew = !post.id;
  return html`<h1>${isNew ? "新しい記事" : "記事を編集"}</h1>
${error ? html`<p class="note err" role="alert">${error}</p>` : ""}
<form method="post" action="${isNew ? "/admin/posts" : `/admin/posts/${post.id}`}">
<div class="field"><label for="p-title">タイトル</label><input id="p-title" name="title" type="text" required maxlength="100" value="${post.title}"></div>
<div class="field"><label for="p-slug">URL名 <span class="hint">英小文字・数字・ハイフン。空なら自動で付けます</span></label><input id="p-slug" name="slug" type="text" maxlength="64" value="${post.slug}"></div>
<div class="field"><label for="p-date">日付 <span class="hint">空なら今日の日付になります</span></label><input id="p-date" name="date" type="date" value="${post.date}"></div>
<div class="field"><label for="p-body">本文 <span class="hint">Markdown</span></label><textarea id="p-body" name="body_md" rows="22">${post.body_md}</textarea></div>
<div class="field"><label class="check"><input type="checkbox" name="published" value="1"${post.published ? raw(" checked") : ""}> 公開する</label></div>
<div class="actions">
<button type="submit">保存</button>
<button type="button" class="sub" id="preview-btn">プレビュー</button>
</div>
</form>
<div id="preview" class="preview prose" hidden></div>
${isNew
  ? ""
  : html`<form class="actions" method="post" action="/admin/posts/${post.id}/delete" data-confirm="この記事を削除します。元に戻せません。よろしいですか?"><button type="submit" class="sub danger">この記事を削除</button></form>`}`;
}

async function editPost(env, id, flash) {
  const row = await env.DB.prepare(
    "SELECT id, slug, title, body_md, published, created_at FROM posts WHERE id = ?",
  )
    .bind(id)
    .first();
  if (!row) return notFound(env, true);

  const post = { ...row, date: fmtDate(row.created_at) };
  return adminPage(env, {
    title: "記事を編集",
    active: "posts",
    body: html`${flashNote(flash)}${postForm(post)}`,
  });
}

async function savePost(request, env, id) {
  const f = await request.formData();
  const draft = {
    id,
    title: cleanLine(f.get("title"), 100),
    slug: cleanLine(f.get("slug"), 64).toLowerCase(),
    date: String(f.get("date") ?? "").trim(),
    body_md: String(f.get("body_md") ?? "").replace(/\r\n/g, "\n").slice(0, 100_000),
    published: f.get("published") ? 1 : 0,
  };
  const fail = (error) =>
    adminPage(env, {
      title: "記事を編集",
      active: "posts",
      status: 400,
      body: postForm(draft, { error }),
    });

  if (!draft.title) return fail("タイトルを入力してください。");
  if (!draft.slug) draft.slug = randomSlug();
  else if (!slugOk(draft.slug)) return fail("URL名は英小文字・数字・ハイフンだけで、先頭は英数字にしてください。");

  let dateIso = null;
  if (draft.date) {
    dateIso = /^\d{4}-\d{2}-\d{2}$/.test(draft.date) ? jstDateToIso(draft.date) : null;
    if (!dateIso) return fail("日付の形式が正しくありません。");
  }

  const now = nowIso();
  try {
    if (id == null) {
      const r = await env.DB.prepare(
        "INSERT INTO posts (slug, title, body_md, published, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
      )
        .bind(draft.slug, draft.title, draft.body_md, draft.published, dateIso ?? now, now)
        .run();
      id = r.meta.last_row_id;
    } else {
      const cur = await env.DB.prepare("SELECT created_at FROM posts WHERE id = ?").bind(id).first();
      if (!cur) return notFound(env, true);
      // 日付欄が元の日付のままなら、時刻まで含めた元の値を保つ
      const created = dateIso && draft.date !== fmtDate(cur.created_at) ? dateIso : cur.created_at;
      await env.DB.prepare(
        "UPDATE posts SET slug = ?, title = ?, body_md = ?, published = ?, created_at = ?, updated_at = ? WHERE id = ?",
      )
        .bind(draft.slug, draft.title, draft.body_md, draft.published, created, now, id)
        .run();
    }
  } catch (err) {
    if (String(err.message).includes("UNIQUE")) return fail("そのURL名はすでに使われています。");
    throw err;
  }
  return redirect(`/admin/posts/${id}?msg=saved`);
}

/* ---------- リンク ---------- */

function linkFields(l) {
  return html`<input type="text" name="name" aria-label="名前" placeholder="名前" required maxlength="40" value="${l.name ?? ""}">
<input type="url" name="url" aria-label="URL" placeholder="https://" required maxlength="300" value="${l.url ?? ""}">
<input class="wide" type="text" name="description" aria-label="ひとこと説明" placeholder="ひとこと説明" maxlength="120" value="${l.description ?? ""}">
<select name="kind" aria-label="種類"><option value="link"${l.kind !== "mutual" ? raw(" selected") : ""}>リンク集</option><option value="mutual"${l.kind === "mutual" ? raw(" selected") : ""}>相互リンク</option></select>
<input type="number" name="sort" aria-label="並び順(小さいほど上)" value="${l.sort ?? 100}">`;
}

async function linksAdmin(env, flash) {
  const { results } = await env.DB.prepare(
    "SELECT id, name, url, description, kind, sort FROM links ORDER BY sort, id",
  ).all();

  return adminPage(env, {
    title: "リンク",
    active: "links",
    body: html`<h1>リンク</h1>
${flashNote(flash)}
<h2>追加</h2>
<form class="linkrow" method="post" action="/admin/links">
${linkFields({})}
<div class="row-actions"><button type="submit">追加</button></div>
</form>
<h2>登録済み</h2>
<p class="muted">並び順は小さい数字が上に出ます。</p>
${results.length
  ? results.map(
      (l) => html`<form class="linkrow" method="post" action="/admin/links/${l.id}">
${linkFields(l)}
<div class="row-actions">
<button type="submit">保存</button>
<button type="submit" class="sub danger" form="del-${l.id}">削除</button>
</div>
</form>
<form id="del-${l.id}" method="post" action="/admin/links/${l.id}/delete" data-confirm="「${l.name}」を削除します。よろしいですか?"></form>`,
    )
  : html`<p class="muted">まだありません。</p>`}`,
  });
}

async function saveLink(request, env, id) {
  const f = await request.formData();
  const name = cleanLine(f.get("name"), 40);
  const href = parseHttpUrl(f.get("url"));
  const description = cleanLine(f.get("description"), 120);
  const kind = f.get("kind") === "mutual" ? "mutual" : "link";
  const n = parseInt(String(f.get("sort") ?? ""), 10);
  const sort = Number.isFinite(n) ? Math.max(-9999, Math.min(9999, n)) : 100;

  if (!name || !href) return redirect("/admin/links?msg=invalid");

  try {
    if (id == null) {
      await env.DB.prepare(
        "INSERT INTO links (name, url, description, kind, sort, created_at) VALUES (?, ?, ?, ?, ?, ?)",
      )
        .bind(name, href, description, kind, sort, nowIso())
        .run();
      return redirect("/admin/links?msg=added");
    }
    await env.DB.prepare(
      "UPDATE links SET name = ?, url = ?, description = ?, kind = ?, sort = ? WHERE id = ?",
    )
      .bind(name, href, description, kind, sort, id)
      .run();
  } catch (err) {
    if (String(err.message).includes("UNIQUE")) return redirect("/admin/links?msg=dup");
    throw err;
  }
  return redirect("/admin/links?msg=saved");
}

/* ---------- 相互リンクの申請 ---------- */

async function requestsAdmin(env, flash) {
  const { results } = await env.DB.prepare(
    "SELECT id, name, url, description, contact, created_at FROM link_requests ORDER BY created_at",
  ).all();

  return adminPage(env, {
    title: "申請",
    active: "requests",
    body: html`<h1>相互リンクの申請</h1>
${flashNote(flash)}
${results.length
  ? html`<p class="muted">承認する前に、相手のサイトにこちらへのリンクがあるかを確認してください。</p>
${results.map(
  (r) => html`<div class="req">
<dl>
<dt>サイト名</dt><dd>${r.name}</dd>
<dt>URL</dt><dd><a href="${r.url}" target="_blank" rel="noopener nofollow">${r.url}</a></dd>
<dt>説明</dt><dd>${r.description || "(なし)"}</dd>
<dt>連絡先</dt><dd>${r.contact || "(なし)"}</dd>
<dt>申請日</dt><dd>${fmtDate(r.created_at)}</dd>
</dl>
<form method="post" action="/admin/requests/${r.id}/approve"><button type="submit">承認して載せる</button></form>
<form method="post" action="/admin/requests/${r.id}/reject" data-confirm="この申請を却下します。よろしいですか?"><button type="submit" class="sub danger">却下</button></form>
</div>`,
)}`
  : html`<p class="muted">いま届いている申請はありません。</p>`}`,
  });
}

async function decideRequest(env, id, action) {
  if (action === "approve") {
    await env.DB.batch([
      env.DB.prepare(
        "INSERT OR IGNORE INTO links (name, url, description, kind, sort, created_at) SELECT name, url, description, 'mutual', 100, ?1 FROM link_requests WHERE id = ?2",
      ).bind(nowIso(), id),
      env.DB.prepare("DELETE FROM link_requests WHERE id = ?").bind(id),
    ]);
    return redirect("/admin/requests?msg=approved");
  }
  await env.DB.prepare("DELETE FROM link_requests WHERE id = ?").bind(id).run();
  return redirect("/admin/requests?msg=rejected");
}

/* ---------- パスワードでのログイン(Access を使わない場合) ---------- */

const MAX_FAILURES = 5; // この回数まちがえたら
const LOCK_MINUTES = 15; // この時間は受け付けない(IPごと)

function loginPage(env, { error, status = 200 } = {}) {
  return page(env, {
    title: "ログイン",
    admin: true,
    status,
    body: html`<h1>ログイン</h1>
${error ? html`<p class="note err" role="alert">${error}</p>` : ""}
<form method="post" action="/admin/login">
<div class="field"><label for="pw">パスワード</label><input id="pw" name="password" type="password" required autocomplete="current-password" autofocus></div>
<button type="submit">ログイン</button>
</form>`,
  });
}

async function loginRoutes(request, env, url) {
  const read = request.method === "GET" || request.method === "HEAD";

  if (url.pathname === "/admin/logout") {
    if (request.method !== "POST" || !sameOrigin(request, url)) return new Response("Forbidden", { status: 403 });
    return new Response(null, {
      status: 303,
      headers: { location: "/admin/login", "set-cookie": sessionCookie("", 0) },
    });
  }

  if (read) return loginPage(env);
  if (request.method !== "POST") return new Response("Method Not Allowed", { status: 405 });
  if (!sameOrigin(request, url)) return new Response("Forbidden", { status: 403 });

  const key = await ipKey(env, request);
  const now = Date.now();
  const since = new Date(now - LOCK_MINUTES * 60_000).toISOString();

  await env.DB.prepare("DELETE FROM login_failures WHERE at < ?")
    .bind(new Date(now - 86_400_000).toISOString())
    .run();
  const { c } = await env.DB.prepare("SELECT COUNT(*) AS c FROM login_failures WHERE ip = ? AND at > ?")
    .bind(key, since)
    .first();
  if (c >= MAX_FAILURES) {
    return loginPage(env, { status: 429, error: `失敗が続いたため、${LOCK_MINUTES}分ほど受け付けません。` });
  }

  const form = await request.formData();
  if (!(await checkPassword(env, form.get("password")))) {
    await env.DB.prepare("INSERT INTO login_failures (ip, at) VALUES (?, ?)").bind(key, new Date(now).toISOString()).run();
    return loginPage(env, { status: 401, error: "パスワードが違います。" });
  }

  await env.DB.prepare("DELETE FROM login_failures WHERE ip = ?").bind(key).run();
  return new Response(null, {
    status: 303,
    headers: { location: "/admin", "set-cookie": sessionCookie(await makeSession(env)) },
  });
}
