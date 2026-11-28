import { handlePublic } from "./routes/public.js";
import { handleAdmin } from "./routes/admin.js";
import { page } from "./lib/layout.js";
import { html } from "./lib/html.js";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    // /log/ のような末尾スラッシュは外して扱う(ルートは除く)
    if (url.pathname.length > 1 && url.pathname.endsWith("/")) {
      url.pathname = url.pathname.slice(0, -1);
      return Response.redirect(url.toString(), 301);
    }

    if (!env.DB) return new Response("D1 (DB) が未設定です。wrangler.jsonc を確認してください。", { status: 503 });

    try {
      if (url.pathname === "/admin" || url.pathname.startsWith("/admin/")) {
        return await handleAdmin(request, env, url);
      }
      return await handlePublic(request, env, url);
    } catch (err) {
      console.error(err);
      return page(env, {
        title: "エラー",
        status: 500,
        body: html`<h1>エラーが起きました</h1><p>時間をおいて、もう一度開いてください。</p>`,
      });
    }
  },
};
