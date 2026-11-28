-- 活動記録(Markdown)
CREATE TABLE posts (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  slug       TEXT    NOT NULL UNIQUE,
  title      TEXT    NOT NULL,
  body_md    TEXT    NOT NULL DEFAULT '',
  published  INTEGER NOT NULL DEFAULT 0,
  created_at TEXT    NOT NULL,
  updated_at TEXT    NOT NULL
);
CREATE INDEX idx_posts_published ON posts (published, created_at DESC);

-- リンク集(kind: link = 自分が貼るリンク / mutual = 相互リンク)
CREATE TABLE links (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT    NOT NULL,
  url         TEXT    NOT NULL UNIQUE,
  description TEXT    NOT NULL DEFAULT '',
  kind        TEXT    NOT NULL CHECK (kind IN ('link', 'mutual')),
  sort        INTEGER NOT NULL DEFAULT 100,
  created_at  TEXT    NOT NULL
);

-- 相互リンクの申請(承認すると links に移る)
CREATE TABLE link_requests (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT NOT NULL,
  url         TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL DEFAULT '',
  contact     TEXT NOT NULL DEFAULT '',
  created_at  TEXT NOT NULL
);
