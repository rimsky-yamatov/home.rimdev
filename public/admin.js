// 管理画面の小さな補助: 削除前の確認、Markdownのプレビュー

document.addEventListener("submit", (e) => {
  const msg = e.target.dataset?.confirm;
  if (msg && !window.confirm(msg)) e.preventDefault();
});

const btn = document.getElementById("preview-btn");
if (btn) {
  btn.addEventListener("click", async () => {
    const out = document.getElementById("preview");
    const body = document.querySelector("[name=body_md]").value;
    btn.disabled = true;
    try {
      const res = await fetch("/admin/preview", {
        method: "POST",
        headers: { "content-type": "text/plain; charset=utf-8" },
        body,
      });
      // 返ってくるのは、本文のHTMLタグを無効にしてサーバーで描画した結果
      out.innerHTML = res.ok ? await res.text() : "<p>プレビューに失敗しました。</p>";
      out.hidden = false;
    } finally {
      btn.disabled = false;
    }
  });
}
