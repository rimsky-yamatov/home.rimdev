-- 動作確認用の初期データ。不要になったら /admin から消してよい。
INSERT INTO posts (slug, title, body_md, published, created_at, updated_at) VALUES (
  'hello',
  'このサイトについて',
  'ここは **Cloudflare Workers** と **D1** で動いているホームページです。' || char(10) || char(10) ||
  '活動記録は `/admin` からMarkdownで書きます。' || char(10) || char(10) ||
  '- 見出し、リスト、コードブロックが使えます' || char(10) ||
  '- 下書きにすると公開されません',
  1,
  '2026-11-28T00:00:00.000Z',
  '2026-11-28T00:00:00.000Z'
);

INSERT INTO links (name, url, description, kind, sort, created_at) VALUES (
  'GitHub',
  'https://github.com/rimsky-yamatov',
  'ソースコードはここに置いています。',
  'link',
  10,
  '2026-11-28T00:00:00.000Z'
);
